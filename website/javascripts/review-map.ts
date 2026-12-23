import { ALL_VISIBLE, createSettings, MapRenderer } from "mudlet-map-renderer";
import {
  parseMudletMap,
  readerFromLoadedMap,
  type LoadedMudletMap,
} from "mudlet-map-renderer/binary";

type ReviewChange = Record<string, unknown> & { changeId: string; type: string; roomNumber?: number; destination?: number };
type PlainRoom = Extract<LoadedMudletMap, { kind: "plain" }>["map"][number]["rooms"][number];
type Snapshot = { loaded: LoadedMudletMap; reader: ReturnType<typeof readerFromLoadedMap>; rooms: Map<number, PlainRoom>; rawVersion: string | null };

const baselineElement = document.querySelector<HTMLDivElement>("#baseline-map")!;
const candidateElement = document.querySelector<HTMLDivElement>("#candidate-map")!;
const baselineStatus = document.querySelector<HTMLElement>("#baseline-map-status")!;
const candidateStatus = document.querySelector<HTMLElement>("#candidate-map-status")!;
const comparisonElement = document.querySelector<HTMLElement>("#map-comparison")!;

let baseline: Snapshot | undefined;
let candidate: Snapshot | undefined;
let published: Snapshot | undefined;
let baselineRenderer: MapRenderer | undefined;
let candidateRenderer: MapRenderer | undefined;
let currentChanges: ReviewChange[] = [];
let differenceMode = false;
let syncing = false;
let blinkTimer: number | undefined;
let wipeMode = false;

function room(snapshot: Snapshot | undefined, roomId: number) {
  return snapshot?.rooms.get(roomId);
}

function allChangedRoomIds(changes: ReviewChange[]) {
  const ids = new Set<number>();
  changes.forEach((change) => {
    if (typeof change.roomNumber === "number") ids.add(change.roomNumber);
    if (typeof change.destination === "number" && change.type.includes("exit")) ids.add(change.destination);
  });
  return ids;
}

function exitPairs(changes: ReviewChange[]) {
  const pairs = new Set<string>();
  changes.forEach((change) => {
    if (typeof change.roomNumber !== "number" || typeof change.destination !== "number" || !change.type.includes("exit")) return;
    pairs.add([change.roomNumber, change.destination].sort((a, b) => a - b).join(":"));
  });
  return pairs;
}

async function fetchSnapshot(
  timesSeen: number,
  ids: string[],
  reviewId?: string,
  expectedVersion?: string,
): Promise<Snapshot> {
  const format = "binary";
  const query = new URLSearchParams({ format, timesSeen: String(timesSeen) });
  if (reviewId) query.set("reviewId", reviewId);
  const response = ids.length
    ? await fetch("map", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, timesSeen, include: ids, reviewId }),
      })
    : await fetch("map?" + query);
  if (response.status === 413)
    throw new Error("This selection is too large to preview. Select fewer reports and try again.");
  if (!response.ok) throw new Error("Map request failed (HTTP " + response.status + ")");
  if (expectedVersion && response.headers.get("X-Map-Version") !== expectedVersion) {
    throw new Error("Pending reports or the baseline changed. Refresh the queue before previewing all reports.");
  }
  const loaded = parseMudletMap(new Uint8Array(await response.arrayBuffer()));
  const rooms = new Map<number, PlainRoom>();
  if (loaded.kind === "plain") {
    for (const area of loaded.map) {
      for (const item of area.rooms) rooms.set(item.id, item);
    }
  }
  return { loaded, reader: readerFromLoadedMap(loaded), rooms, rawVersion: response.headers.get("X-Map-Version-Raw") };
}

function rendererFor(snapshot: Snapshot, element: HTMLDivElement) {
  const settings = createSettings();
  settings.backgroundColor = "#081321";
  settings.gridEnabled = true;
  settings.areaName = false;
  settings.highlight.fillAlpha = 0.18;
  settings.highlight.strokeWidth = 0.11;
  return new MapRenderer(snapshot.reader, settings, element);
}

function resizeRenderer(renderer: MapRenderer | undefined, element: HTMLDivElement) {
  if (!renderer) return;
  renderer.camera.setSize(element.clientWidth, element.clientHeight);
  renderer.refresh();
}

function draw(renderer: MapRenderer | undefined, snapshot: Snapshot | undefined, other: Snapshot | undefined, element: HTMLDivElement, roomId?: number) {
  if (!renderer || !snapshot) return;
  const ownRoom = roomId === undefined ? undefined : room(snapshot, roomId);
  const target = roomId === undefined
    ? (snapshot.loaded.kind === "plain" ? snapshot.loaded.map[0]?.rooms[0] : undefined)
    : ownRoom || room(other, roomId);
  if (!target || !snapshot.reader.getArea(target.area)) {
    element.style.visibility = "hidden";
    return;
  }
  element.style.visibility = "";
  renderer.drawArea(target.area, target.z);
  if (roomId === undefined || ownRoom) {
    renderer.setPosition(target.id, false);
    renderer.centerOn(target.id, true);
  } else {
    renderer.clearPosition();
    renderer.camera.panToMapPoint(target.x, target.y);
  }
}

function drawComparison(roomId?: number) {
  syncing = true;
  try {
    draw(baselineRenderer, baseline, candidate, baselineElement, roomId);
    draw(candidateRenderer, candidate, baseline, candidateElement, roomId);
  } finally {
    syncing = false;
  }
}

function applyLens(renderer: MapRenderer | undefined, changes: ReviewChange[]) {
  if (!renderer) return;
  if (!differenceMode) {
    renderer.setLens(ALL_VISIBLE);
    return;
  }
  const ids = allChangedRoomIds(changes);
  const pairs = exitPairs(changes);
  renderer.setLens({
    isVisible: (item) => ids.has(item.id),
    getExitTreatment: (exit) => pairs.has([exit.a, exit.b].sort((a, b) => a - b).join(":")) ? "full" : "hidden",
    getVersion: () => 1,
  });
}

function highlight(renderer: MapRenderer | undefined, own: Snapshot | undefined, other: Snapshot | undefined, changes: ReviewChange[], missingColor: string) {
  if (!renderer) return;
  renderer.clearHighlights();
  allChangedRoomIds(changes).forEach((id) => {
    const here = room(own, id);
    const there = room(other, id);
    if (!here) return;
    renderer.renderHighlight(id, !there ? missingColor : "#ffbe55");
  });
}

function sync(from: MapRenderer, to: MapRenderer) {
  from.on("zoom", ({ zoom }) => {
    if (syncing) return;
    syncing = true;
    to.zoomToCenter(zoom);
    syncing = false;
  });
  from.on("pan", (bounds) => {
    if (syncing) return;
    syncing = true;
    to.camera.panToMapPoint((bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2);
    syncing = false;
  });
  from.on("roomclick", ({ roomId }) => focus(roomId));
  from.on("areaexitclick", ({ targetRoomId }) => focus(targetRoomId));
}

function announceRoom(roomId: number) {
  window.dispatchEvent(new CustomEvent("crowdmapreview:roomselect", { detail: { roomId } }));
}

export function focus(roomId: number) {
  const present = Boolean(room(baseline, roomId) || room(candidate, roomId));
  if (present) drawComparison(roomId);
  announceRoom(roomId);
  return present;
}

export async function show(ids: string[], changes: ReviewChange[], roomId?: number, reviewId?: string, allReports = false, expectedVersion?: string) {
  baselineStatus.textContent = "Loading…";
  candidateStatus.textContent = "Loading…";
  window.clearInterval(blinkTimer);
  comparisonElement.classList.remove("blinking");
  try {
    const result = await Promise.all([
      fetchSnapshot(2147483647, [], reviewId),
      allReports
        ? fetchSnapshot(0, [], reviewId, expectedVersion)
        : fetchSnapshot(ids.length > 0 ? 0 : 2147483647, ids, reviewId),
    ]);
    if (!reviewId && result[0].rawVersion && result[1].rawVersion && result[0].rawVersion !== result[1].rawVersion) {
      throw new Error("The baseline changed while loading the maps. Refresh the queue before previewing reports.");
    }
    currentChanges = changes;
    baseline = result[0];
    candidate = result[1];
    if (!reviewId) published = baseline;
    window.dispatchEvent(new CustomEvent("crowdmapreview:locations", { detail: getLocationContext() }));
    baselineRenderer?.destroy();
    candidateRenderer?.destroy();
    baselineElement.replaceChildren();
    candidateElement.replaceChildren();
    baselineRenderer = rendererFor(baseline, baselineElement);
    candidateRenderer = rendererFor(candidate, candidateElement);
    sync(baselineRenderer, candidateRenderer);
    sync(candidateRenderer, baselineRenderer);
    applyLens(baselineRenderer, changes);
    applyLens(candidateRenderer, changes);
    highlight(baselineRenderer, baseline, candidate, changes, "#ff6f7d");
    highlight(candidateRenderer, candidate, baseline, changes, "#5ee1b2");
    drawComparison(roomId);
    baselineStatus.textContent = reviewId ? "Staged upstream" : "Published map";
    const count = allReports ? changes.length : ids.length;
    candidateStatus.textContent = count ? count + " report" + (count === 1 ? "" : "s") + " applied" : "No additional reports";
    if (roomId) announceRoom(roomId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Map preview unavailable";
    baselineStatus.textContent = message;
    candidateStatus.textContent = message;
    throw error;
  }
}

export function setDifferenceMode(enabled: boolean) {
  differenceMode = enabled;
  applyLens(baselineRenderer, currentChanges);
  applyLens(candidateRenderer, currentChanges);
}

export function setWipe(value: number) {
  comparisonElement.style.setProperty("--wipe-position", String(value) + "%");
}

export function setWipeMode(enabled: boolean) {
  wipeMode = enabled;
  if (!enabled && blinkTimer) {
    window.clearInterval(blinkTimer);
    blinkTimer = undefined;
    comparisonElement.classList.remove("blinking");
    candidateElement.parentElement?.classList.remove("blink-hidden");
  }
  comparisonElement.classList.toggle("wipe", enabled);
  window.requestAnimationFrame(() => {
    resizeRenderer(baselineRenderer, baselineElement);
    resizeRenderer(candidateRenderer, candidateElement);
  });
}

export function toggleBlink() {
  if (!wipeMode) return false;
  if (blinkTimer) {
    window.clearInterval(blinkTimer);
    blinkTimer = undefined;
    comparisonElement.classList.remove("blinking");
    candidateElement.parentElement?.classList.remove("blink-hidden");
    return false;
  }
  blinkTimer = window.setInterval(() => candidateElement.parentElement?.classList.toggle("blink-hidden"), 650);
  comparisonElement.classList.add("blinking");
  return true;
}

// The published snapshot supplies names and former area membership for targets
// removed by staged upstream. Candidate selection never changes queue grouping.
export function getLocationContext() {
  const rooms = new Map<number, { areaId: number; name: string; absent: boolean }>();
  const areas = new Map<number, { name: string; absent: boolean }>();
  for (const snapshot of new Set([published, baseline])) {
    if (!snapshot) continue;
    const absent = snapshot !== baseline;
    if (snapshot.loaded.kind === "plain") {
      for (const area of snapshot.loaded.map) {
        areas.set(Number(area.areaId), { name: area.areaName, absent });
        for (const item of area.rooms) {
          rooms.set(item.id, { areaId: item.area, name: item.name, absent });
        }
      }
    } else {
      const skeleton = snapshot.loaded.skeleton;
      for (const [areaId, name] of Object.entries(skeleton.areaNames)) {
        areas.set(Number(areaId), { name, absent });
      }
      for (let index = 0; index < skeleton.count; index++) {
        const areaId = skeleton.area[index];
        if (!areas.has(areaId) || (areas.get(areaId)?.absent && !absent)) {
          areas.set(areaId, { name: skeleton.areaNames[areaId] ?? "", absent });
        }
        rooms.set(skeleton.id[index], {
          areaId, name: skeleton.names?.[index] ?? "", absent,
        });
      }
    }
  }
  return { rooms, areas, loaded: Boolean(baseline) };
}

export function getRoomComparison(roomId: number) {
  return { baseline: room(baseline, roomId), candidate: room(candidate, roomId), changes: currentChanges.filter((item) => item.roomNumber === roomId || item.destination === roomId) };
}

window.CrowdmapReviewMap = { focus, getRoomComparison, setDifferenceMode, setWipe, setWipeMode, show, toggleBlink };
