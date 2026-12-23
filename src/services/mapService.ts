import { provide } from "@inversifyjs/binding-decorators";
import { inject } from "inversify";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  copyFile,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { config, type MapProject } from "../config/values.js";
import { downloadMapFile, downloadMapVersion } from "../fileDownloads.js";
import {
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
} from "../models/api/error.js";
import type { Change } from "../models/business/change.js";
import type { MapChangelog } from "../models/business/changelog.js";
import {
  changeBusinessToWorker,
  MapWorkerRequest,
  MapWorkerResponse,
} from "../models/business/mapWorker.js";
import {
  log,
  mapWorkerCompleted,
  mapWorkerFailed,
  mapWorkerStarted,
} from "../observability.js";
import {
  CHANGELOG_PROMPT_VERSION,
  generateNotes,
  type GeneratedNotes,
} from "./changelogGenerator.js";
import {
  ChangeService,
  type ProjectChangeRepository,
} from "./changeService.js";
import { MapOutputCache } from "./mapOutputCache.js";

interface ProjectRuntimeState {
  baselineUpdateQueue: Promise<void>;
  baselineUpdateRevision: number;
  stagedUpstreamReviews: Map<string, StagedUpstreamReview>;
  availabilityError?: Error;
}

export interface ChangeSnapshot {
  changes: Change[];
  version: string;
  rawVersion: string;
}

export interface MapFileSnapshot extends ChangeSnapshot {
  file: string;
}

export interface RendererSnapshot extends ChangeSnapshot {
  content: string;
}

export interface UpstreamReviewSnapshot {
  id: string;
  baselineVersion: string;
  upstreamVersion: string;
  reconciliation: NonNullable<MapWorkerResponse["reconciliation"]>;
}

interface StagedUpstreamReview extends UpstreamReviewSnapshot {
  mapFile: string;
  directory: string;
}

interface BaselineReplacement {
  baselineVersion: string;
  complete(): Promise<void>;
  reconciliation: NonNullable<MapWorkerResponse["reconciliation"]>;
  rollback(): Promise<void>;
}

export interface BaselineUpdateResult {
  automaticallyResolved: number;
  baselineVersion: string;
  upstreamConflicts: number;
  upstreamConflictDetails: { changeId: string; reason: string }[];
}

@provide(MapService, (binding) => binding.inSingletonScope())
export class MapService {
  private readonly runtimes = new Map<string, ProjectRuntimeState>();
  private readonly outputCache = new MapOutputCache(
    config.mapCacheMaxBytes,
    config.mapCacheMaxEntries,
  );
  constructor(@inject(ChangeService) private changeService: ChangeService) {}

  private project(project?: MapProject): MapProject {
    const resolved =
      project ??
      (config.projects.length === 1 ? config.projects[0] : undefined);
    if (!resolved)
      throw new Error(
        "A project context is required in a multi-project deployment",
      );
    return resolved;
  }

  private runtime(project: MapProject): ProjectRuntimeState {
    let runtime = this.runtimes.get(project.id);
    if (!runtime) {
      runtime = {
        baselineUpdateQueue: Promise.resolve(),
        baselineUpdateRevision: 0,
        stagedUpstreamReviews: new Map(),
      };
      this.runtimes.set(project.id, runtime);
    }
    return runtime;
  }

  private enqueueStagedReviewExpiry(
    runtime: ProjectRuntimeState,
    project: MapProject,
    reviewId: string,
  ): void {
    const expiration = runtime.baselineUpdateQueue.then(async () => {
      const expired = runtime.stagedUpstreamReviews.get(reviewId);
      if (!expired) return;
      runtime.stagedUpstreamReviews.delete(reviewId);
      await rm(expired.directory, { recursive: true, force: true }).catch(
        (error: unknown) => {
          log("warn", "staged_upstream_review_cleanup_failed", {
            error,
            projectId: project.id,
            reviewId,
          });
        },
      );
    });
    runtime.baselineUpdateQueue = expiration.then(
      () => undefined,
      () => undefined,
    );
  }

  private assertAvailable(project: MapProject): void {
    const error = this.runtime(project).availabilityError;
    if (error)
      throw new ServiceUnavailableError(
        `Map project ${project.id} is unavailable`,
        { cause: error },
      );
  }

  private changes(project: MapProject): ProjectChangeRepository {
    if (typeof this.changeService.forProject === "function")
      return this.changeService.forProject(project.id);
    // Compatibility for focused unit-test doubles written before project scoping.
    return {
      addChange: (change) => this.changeService.addChange(change, project.id),
      getChanges: (timesSeen, include, exclude, reporter) =>
        this.changeService.getChanges(
          timesSeen,
          include,
          exclude,
          project.id,
          reporter,
        ),
      applyChanges: (apply) =>
        this.changeService.applyChanges(apply, project.id),
      reconcileChanges: (resolved) =>
        this.changeService.reconcileChanges(resolved, project.id),
      deleteChanges: (changeIds) =>
        this.changeService.deleteChanges(changeIds, project.id),
    };
  }

  public async deletePendingChanges(
    changeIds: string[],
    projectDefinition?: MapProject,
  ): Promise<number> {
    const project = this.project(projectDefinition);
    this.assertAvailable(project);
    const runtime = this.runtime(project);
    const repository = this.changes(project);
    const deletion = runtime.baselineUpdateQueue.then(async () => {
      runtime.baselineUpdateRevision += 1;
      return repository.deleteChanges(changeIds);
    });
    runtime.baselineUpdateQueue = deletion.then(
      () => undefined,
      () => undefined,
    );
    return deletion;
  }

  public async initializeProject(projectDefinition: MapProject): Promise<void> {
    const project = this.project(projectDefinition);
    const runtime = this.runtime(project);
    try {
      if (!existsSync(project.mapFile)) await downloadMapFile(project);
      if (!existsSync(project.versionFile)) await downloadMapVersion(project);
      await this.validateBaselineContents(project);
      runtime.availabilityError = undefined;
    } catch (error) {
      runtime.availabilityError =
        error instanceof Error ? error : new Error(String(error));
      throw error;
    }
  }

  public projectStatus(project: MapProject): {
    id: string;
    name: string;
    status: "ok" | "unavailable";
  } {
    return {
      id: project.id,
      name: project.name,
      status: this.runtime(project).availabilityError ? "unavailable" : "ok",
    };
  }

  public async getTempMapFileName(): Promise<string> {
    return join(await mkdtemp(join(tmpdir(), "mudlet-map-")), "map");
  }

  public async getChangedMapFile(
    timesSeen: number,
    format: "binary" | "json",
    include: string[] = [],
    exclude: string[] = [],
    mapFile?: string,
    rawVersionOverride?: string,
    projectDefinition?: MapProject,
    reporter?: string,
    expectedVersion?: string,
  ): Promise<MapFileSnapshot> {
    const project = this.project(projectDefinition);
    this.assertAvailable(project);
    const runtime = this.runtime(project);
    const useCache =
      mapFile === undefined &&
      rawVersionOverride === undefined &&
      config.mapCacheMaxBytes > 0 &&
      config.mapCacheMaxEntries > 0;
    mapFile ??= project.mapFile;
    // A concurrent baseline update can require regenerating the file.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    while (true) {
      const updateRevision = runtime.baselineUpdateRevision;
      await runtime.baselineUpdateQueue;
      const [changes, rawVersion] = await Promise.all([
        this.changes(project).getChanges(timesSeen, include, exclude, reporter),
        rawVersionOverride ?? this.readRawVersion(project),
      ]);
      if (updateRevision !== runtime.baselineUpdateRevision) continue;
      const version = this.buildVersion(changes, rawVersion);
      if (expectedVersion !== undefined && expectedVersion !== version)
        throw new ConflictError(
          "The requested map version is no longer current",
        );
      const file = await this.getTempMapFileName();
      try {
        const generate = async (): Promise<Buffer> => {
          const generatedFile = await this.getTempMapFileName();
          try {
            await this.runMapWorker({
              changes: changes.map(changeBusinessToWorker),
              mapFile,
              operation: format,
              outputFile: generatedFile,
            });
            return await readFile(generatedFile);
          } finally {
            await rm(dirname(generatedFile), { recursive: true, force: true });
          }
        };
        if (useCache) {
          const data = await this.outputCache.get(
            JSON.stringify([
              project.id,
              project.mapFile,
              updateRevision,
              version,
              format,
            ]),
            generate,
            () => updateRevision === runtime.baselineUpdateRevision,
          );
          await writeFile(file, data);
        } else {
          await this.runMapWorker({
            changes: changes.map(changeBusinessToWorker),
            mapFile,
            operation: format,
            outputFile: file,
          });
        }
        if (expectedVersion !== undefined) {
          const selected = await this.getChangesSnapshot(
            timesSeen,
            include,
            exclude,
            project,
            reporter,
          );
          if (selected.version !== expectedVersion)
            throw new ConflictError(
              "The requested map version is no longer current",
            );
        }
        if (updateRevision === runtime.baselineUpdateRevision) {
          return {
            changes,
            file,
            rawVersion,
            version,
          };
        }
      } catch (error) {
        await rm(dirname(file), { recursive: true, force: true });
        throw error;
      }
      await rm(dirname(file), { recursive: true, force: true });
    }
  }

  public async stageUpstreamReview(
    expectedBaselineVersion: string,
    projectDefinition?: MapProject,
  ): Promise<UpstreamReviewSnapshot> {
    const project = this.project(projectDefinition);
    this.assertAvailable(project);
    const runtime = this.runtime(project);
    await runtime.baselineUpdateQueue;
    const baselineVersion = await this.readRawVersion(project);
    if (expectedBaselineVersion !== baselineVersion) {
      throw new ConflictError(
        "The map version provided does not match the current map version",
      );
    }
    const directory = await mkdtemp(
      join(tmpdir(), "crowdmap-upstream-review-"),
    );
    const mapFile = join(directory, "map");
    const versionFile = join(directory, "version");
    try {
      await Promise.all([
        downloadMapFile(project, mapFile),
        downloadMapVersion(project, versionFile),
      ]);
      const upstreamVersion = (await readFile(versionFile, "utf8")).trim();
      if (!upstreamVersion)
        throw new Error("Downloaded upstream version is empty");
      await this.runMapWorker({ changes: [], mapFile, operation: "validate" });
      const changes = await this.changes(project).getChanges(0);
      const response = await this.runMapWorker({
        changes: changes.map(changeBusinessToWorker),
        comparisonMapFile: mapFile,
        mapFile: project.mapFile,
        operation: "reconcile",
      });
      if (!response.reconciliation)
        throw new Error("Map worker returned no reconciliation result");
      const id = randomUUID();
      const staged: StagedUpstreamReview = {
        id,
        baselineVersion,
        upstreamVersion,
        reconciliation: response.reconciliation,
        mapFile,
        directory,
      };
      runtime.stagedUpstreamReviews.set(id, staged);
      setTimeout(
        () => {
          this.enqueueStagedReviewExpiry(runtime, project, id);
        },
        60 * 60 * 1000,
      ).unref();
      return {
        id: staged.id,
        baselineVersion: staged.baselineVersion,
        upstreamVersion: staged.upstreamVersion,
        reconciliation: staged.reconciliation,
      };
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  }

  public getStagedUpstreamReview(
    id: string,
    projectDefinition?: MapProject,
  ): StagedUpstreamReview {
    const project = this.project(projectDefinition);
    this.assertAvailable(project);
    const staged = this.runtime(project).stagedUpstreamReviews.get(id);
    if (!staged)
      throw new NotFoundError(
        "The staged upstream review has expired; load it again.",
      );
    return staged;
  }

  public async getRendererSnapshot(
    timesSeen: number,
    include: string[] = [],
    exclude: string[] = [],
    projectDefinition?: MapProject,
    reporter?: string,
  ): Promise<RendererSnapshot> {
    const project = this.project(projectDefinition);
    this.assertAvailable(project);
    const runtime = this.runtime(project);
    // A concurrent baseline update can require regenerating the content.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    while (true) {
      const updateRevision = runtime.baselineUpdateRevision;
      await runtime.baselineUpdateQueue;
      const [changes, rawVersion] = await Promise.all([
        this.changes(project).getChanges(timesSeen, include, exclude, reporter),
        this.readRawVersion(project),
      ]);
      if (updateRevision !== runtime.baselineUpdateRevision) continue;
      const version = this.buildVersion(changes, rawVersion);
      const data = await this.outputCache.get(
        JSON.stringify([
          project.id,
          project.mapFile,
          updateRevision,
          version,
          "renderer",
        ]),
        async () => {
          const response = await this.runMapWorker({
            changes: changes.map(changeBusinessToWorker),
            mapFile: project.mapFile,
            operation: "renderer",
          });
          if (!response.content)
            throw new Error("Map worker returned no renderer content");
          return Buffer.from(response.content);
        },
        () => updateRevision === runtime.baselineUpdateRevision,
      );
      if (updateRevision === runtime.baselineUpdateRevision) {
        return {
          changes,
          content: data.toString(),
          rawVersion,
          version,
        };
      }
    }
  }

  private buildVersion(changes: Change[], baseVersion: string): string {
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(changes.map((change) => change.changeId)))
      .digest("base64url");
    return `${baseVersion}.${fingerprint}`;
  }

  public async getChangesSnapshot(
    timesSeen: number,
    include: string[] = [],
    exclude: string[] = [],
    projectDefinition?: MapProject,
    reporter?: string,
  ): Promise<ChangeSnapshot> {
    const project = this.project(projectDefinition);
    this.assertAvailable(project);
    const runtime = this.runtime(project);
    // A concurrent baseline update can require retrying the snapshot.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    while (true) {
      const updateRevision = runtime.baselineUpdateRevision;
      await runtime.baselineUpdateQueue;
      const [changes, rawVersion] = await Promise.all([
        this.changes(project).getChanges(timesSeen, include, exclude, reporter),
        this.readRawVersion(project),
      ]);
      if (updateRevision === runtime.baselineUpdateRevision) {
        return {
          changes,
          rawVersion,
          version: this.buildVersion(changes, rawVersion),
        };
      }
    }
  }

  public async getChangelog(
    timesSeen: number,
    expectedVersion: string,
    include: string[] = [],
    exclude: string[] = [],
    projectDefinition?: MapProject,
    reporter?: string,
  ): Promise<MapChangelog> {
    const project = this.project(projectDefinition);
    const runtime = this.runtime(project);
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    while (true) {
      const revision = runtime.baselineUpdateRevision;
      const snapshot = await this.getChangesSnapshot(
        timesSeen,
        include,
        exclude,
        project,
        reporter,
      );
      if (revision !== runtime.baselineUpdateRevision) continue;
      if (snapshot.version !== expectedVersion)
        throw new ConflictError(
          "The requested map version is no longer current",
        );
      const data = await this.outputCache.get(
        JSON.stringify([
          "changelog",
          project.id,
          project.mapFile,
          revision,
          snapshot.version,
          config.changelogModel,
          config.changelogBaseUrl,
          config.changelogInputFormat,
          config.changelogMaxTokens,
          config.changelogTimeoutMs,
          config.changelogGenerationTimeoutMs,
          config.changelogReasoningEnabled,
          config.changelogPrompt,
          project.game,
          project.name,
          CHANGELOG_PROMPT_VERSION,
          "en",
          config.changelogEnabled || Boolean(config.changelogApiKey),
        ]),
        async (publishInterim) => {
          const result =
            snapshot.changes.length === 0
              ? { overview: [] }
              : await this.runMapWorker({
                  changes: snapshot.changes.map(changeBusinessToWorker),
                  mapFile: project.mapFile,
                  operation: "changelog",
                });
          if (!result.overview) throw new Error("Missing changelog overview");
          const responseTimeout = config.changelogTimeoutMs;
          const generationTimeout = publishInterim
            ? config.changelogGenerationTimeoutMs
            : responseTimeout;
          const generated = await generateNotes(
            result.overview,
            config.changelogApiKey,
            config.changelogModel,
            generationTimeout,
            { game: project.game, mapName: project.name },
            config.changelogReasoningEnabled,
            config.changelogPrompt,
            {
              baseUrl: config.changelogBaseUrl,
              enabled:
                config.changelogEnabled || Boolean(config.changelogApiKey),
              inputFormat: config.changelogInputFormat,
              maxTokens: config.changelogMaxTokens,
              interim:
                publishInterim && responseTimeout < generationTimeout
                  ? {
                      timeoutMs: responseTimeout,
                      publish: (notes) => {
                        const interim: GeneratedNotes = {
                          notes,
                          retryableFailure: false,
                        };
                        publishInterim(
                          Buffer.from(JSON.stringify(interim)),
                        );
                      },
                    }
                  : undefined,
            },
          );
          return Buffer.from(JSON.stringify(generated));
        },
        () => revision === runtime.baselineUpdateRevision,
        (data) =>
          (JSON.parse(data.toString()) as GeneratedNotes).retryableFailure
            ? 60000
            : Infinity,
      );
      const current = await this.getChangesSnapshot(
        timesSeen,
        include,
        exclude,
        project,
        reporter,
      );
      if (current.version !== expectedVersion)
        throw new ConflictError(
          "The requested map version is no longer current",
        );
      if (revision !== runtime.baselineUpdateRevision) continue;
      return {
        ...(JSON.parse(data.toString()) as GeneratedNotes).notes,
        baseVersion: snapshot.rawVersion,
        mapVersion: snapshot.version,
      };
    }
  }

  public async getVersion(
    timesSeen: number,
    project?: MapProject,
    reporter?: string,
    include: string[] = [],
    exclude: string[] = [],
  ): Promise<string> {
    return (
      await this.getChangesSnapshot(
        timesSeen,
        include,
        exclude,
        project,
        reporter,
      )
    ).version;
  }

  public async getRawVersion(projectDefinition?: MapProject) {
    const project = this.project(projectDefinition);
    this.assertAvailable(project);
    const runtime = this.runtime(project);
    // A concurrent baseline update can require retrying the read.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    while (true) {
      const updateRevision = runtime.baselineUpdateRevision;
      await runtime.baselineUpdateQueue;
      const version = await this.readRawVersion(project);
      if (updateRevision === runtime.baselineUpdateRevision) {
        return version;
      }
    }
  }

  private async readRawVersion(project: MapProject): Promise<string> {
    return (await readFile(project.versionFile, "utf-8")).trim();
  }

  private runMapWorker(request: MapWorkerRequest): Promise<MapWorkerResponse> {
    const compiledWorker = new URL("../workers/mapWorker.js", import.meta.url);
    const testWorker = new URL(
      "../../build/src/workers/mapWorker.js",
      import.meta.url,
    );
    const workerFile = existsSync(compiledWorker)
      ? compiledWorker
      : process.env.NODE_ENV === "test" && existsSync(testWorker)
        ? testWorker
        : new URL("../workers/mapWorker.ts", import.meta.url);
    const worker = new Worker(workerFile, {
      execArgv: workerFile.pathname.endsWith(".ts")
        ? ["--loader", "ts-node/esm", "--no-warnings"]
        : undefined,
      env: workerFile.pathname.endsWith(".ts")
        ? { ...process.env, TS_NODE_TRANSPILE_ONLY: "true" }
        : undefined,
      workerData: request,
    });
    const start = process.hrtime.bigint();
    mapWorkerStarted(request.operation);
    return new Promise((resolve, reject) => {
      let settled = false;
      const complete = (response: MapWorkerResponse): void => {
        if (settled) return;
        settled = true;
        mapWorkerCompleted(
          request.operation,
          Number(process.hrtime.bigint() - start) / 1e9,
        );
        resolve(response);
      };
      const fail = (error: Error): void => {
        if (settled) return;
        settled = true;
        mapWorkerFailed(request.operation);
        reject(error);
      };
      worker.once("message", (response: MapWorkerResponse) => {
        complete(response);
      });
      worker.once("error", fail);
      worker.once("exit", (code) => {
        if (code !== 0) {
          fail(
            new Error(`Map worker stopped with exit code ${code.toString()}`),
          );
        } else {
          fail(new Error("Map worker stopped without returning a response"));
        }
      });
    });
  }

  public async validateBaseline(projectDefinition?: MapProject): Promise<void> {
    const project = this.project(projectDefinition);
    this.assertAvailable(project);
    const runtime = this.runtime(project);
    await runtime.baselineUpdateQueue;
    await this.validateBaselineContents(project);
  }

  private async validateBaselineContents(project: MapProject): Promise<void> {
    const version = await this.readRawVersion(project);
    if (!version) {
      throw new Error("Baseline version is empty");
    }
    await this.runMapWorker({
      changes: [],
      mapFile: project.mapFile,
      operation: "validate",
    });
  }

  private async replaceBaseline(
    changes: Change[],
    project: MapProject,
    stagedReview?: StagedUpstreamReview,
  ): Promise<BaselineReplacement> {
    const suffix = randomUUID();
    const stagedMap = `${project.mapFile}.${suffix}.staged`;
    const stagedVersion = `${project.versionFile}.${suffix}.staged`;
    const backupMap = `${project.mapFile}.${suffix}.backup`;
    const backupVersion = `${project.versionFile}.${suffix}.backup`;
    const cleanup = async (): Promise<void> => {
      await Promise.all(
        [stagedMap, stagedVersion, backupMap, backupVersion].map((file) =>
          rm(file, { force: true }),
        ),
      );
    };
    let baselineVersion: string;
    let reconciliation: NonNullable<MapWorkerResponse["reconciliation"]>;

    try {
      await Promise.all(
        stagedReview
          ? [
              copyFile(stagedReview.mapFile, stagedMap),
              writeFile(stagedVersion, stagedReview.upstreamVersion, "utf8"),
            ]
          : [
              downloadMapFile(project, stagedMap),
              downloadMapVersion(project, stagedVersion),
            ],
      );
      baselineVersion = (await readFile(stagedVersion, "utf8")).trim();
      if (!baselineVersion) {
        throw new Error("Downloaded baseline version is empty");
      }
      await this.runMapWorker({
        changes: [],
        mapFile: stagedMap,
        operation: "validate",
      });
      const reconciliationResponse = await this.runMapWorker({
        changes: changes.map(changeBusinessToWorker),
        comparisonMapFile: stagedMap,
        mapFile: project.mapFile,
        operation: "reconcile",
      });
      if (!reconciliationResponse.reconciliation) {
        throw new Error("Map worker returned no reconciliation result");
      }
      reconciliation = reconciliationResponse.reconciliation;
      await Promise.all([
        copyFile(project.mapFile, backupMap),
        copyFile(project.versionFile, backupVersion),
      ]);
      try {
        await rename(stagedMap, project.mapFile);
        await rename(stagedVersion, project.versionFile);
      } catch (error) {
        await Promise.all([
          copyFile(backupMap, project.mapFile),
          copyFile(backupVersion, project.versionFile),
        ]);
        throw error;
      }
    } catch (error) {
      await cleanup();
      throw error;
    }

    return {
      baselineVersion,
      complete: cleanup,
      reconciliation,
      rollback: async () => {
        await Promise.all([
          copyFile(backupMap, project.mapFile),
          copyFile(backupVersion, project.versionFile),
        ]);
        await cleanup();
      },
    };
  }

  public async applyBaselineUpdate(
    expectedVersion: string,
    obsoleteChanges: string[],
    reviewId?: string,
    projectDefinition?: MapProject,
  ): Promise<BaselineUpdateResult> {
    const project = this.project(projectDefinition);
    this.assertAvailable(project);
    const runtime = this.runtime(project);
    const repository = this.changes(project);
    const update = runtime.baselineUpdateQueue.then(async () => {
      const serverVersion = await this.readRawVersion(project);
      if (expectedVersion !== serverVersion) {
        throw new ConflictError(
          "The map version provided does not match the current map version",
        );
      }
      const stagedReview = reviewId
        ? runtime.stagedUpstreamReviews.get(reviewId)
        : undefined;
      if (reviewId && !stagedReview) {
        throw new NotFoundError(
          "The staged upstream review has expired; load it again.",
        );
      }
      if (stagedReview && stagedReview.baselineVersion !== serverVersion) {
        throw new ConflictError(
          "The staged review no longer matches the current map version",
        );
      }

      runtime.baselineUpdateRevision += 1;
      const changes = await repository.getChanges(0);
      const replacement = await this.replaceBaseline(
        changes,
        project,
        stagedReview,
      );
      const automaticallyResolved = replacement.reconciliation
        .filter((result) => result.status === "resolved")
        .map((result) => result.changeId);
      const resolved = Array.from(
        new Set([...obsoleteChanges, ...automaticallyResolved]),
      );
      const conflicts = replacement.reconciliation
        .filter(
          (result) =>
            result.status === "upstream-conflict" &&
            !resolved.includes(result.changeId),
        )
        .map((result) => ({
          changeId: result.changeId,
          reason: result.reason ?? "Upstream changed the reported target.",
        }));
      try {
        await repository.reconcileChanges(resolved);
      } catch (error) {
        await replacement.rollback();
        throw error;
      }
      await replacement.complete();
      if (stagedReview) {
        runtime.stagedUpstreamReviews.delete(stagedReview.id);
        await rm(stagedReview.directory, {
          recursive: true,
          force: true,
        }).catch((error: unknown) => {
          log("warn", "staged_upstream_review_cleanup_failed", {
            error,
            projectId: project.id,
            reviewId: stagedReview.id,
          });
        });
      }
      return {
        automaticallyResolved: automaticallyResolved.filter(
          (changeId) => !obsoleteChanges.includes(changeId),
        ).length,
        baselineVersion: replacement.baselineVersion,
        upstreamConflicts: conflicts.length,
        upstreamConflictDetails: conflicts,
      };
    });
    runtime.baselineUpdateQueue = update.then(
      () => undefined,
      () => undefined,
    );
    return update;
  }
}
