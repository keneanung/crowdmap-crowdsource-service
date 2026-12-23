import { expect, jest, test } from "@jest/globals";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import * as model from "../website/javascripts/review-model.js";

class Element {
  children: Element[] = [];
  textContent = "";
  className = "";
  hidden = false;
  disabled = false;
  checked = false;
  open = false;
  value = "";
  dataset: Record<string, string> = {};
  classList = { add: jest.fn(), remove: jest.fn(), toggle: jest.fn() };
  listeners = new Map<string, (event?: unknown) => unknown>();
  append(...children: Element[]) {
    this.children.push(...children);
  }
  appendChild(child: Element) {
    this.append(child);
  }
  add(child: Element) {
    this.append(child);
  }
  replaceChildren(...children: Element[]) {
    this.children = children;
  }
  setAttribute = jest.fn();
  querySelector(selector: string): Element | undefined {
    return this.querySelectorAll(selector)[0];
  }
  querySelectorAll(selector: string): Element[] {
    const classes = selector.slice(1).split(".");
    return this.children.flatMap((child) => [
      ...(classes.every((name) => child.className.split(" ").includes(name))
        ? [child]
        : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  addEventListener(event: string, listener: (event?: unknown) => unknown) {
    this.listeners.set(event, listener);
  }
  async click() {
    await this.listeners.get("click")?.({ stopPropagation: jest.fn() });
  }
}

const reports = [
  {
    changeId: "a",
    type: "room-name",
    roomNumber: 1,
    name: "First",
    reporters: 1,
  },
  {
    changeId: "b",
    type: "room-name",
    roomNumber: 2,
    name: "Second",
    reporters: 1,
  },
];

async function review(
  reportList: model.ReviewChange[] = reports,
  locationContext?: model.ReviewLocationContext,
  initialRawVersion = "v1",
) {
  const source = await readFile(
    new URL("../website/javascripts/review.js", import.meta.url),
    "utf8",
  );
  const elements = new Map<string, Element>();
  const element = (selector: string) => {
    const existing = elements.get(selector);
    if (existing) return existing;
    const created = new Element();
    elements.set(selector, created);
    return created;
  };
  const windowListeners = new Map<
    string,
    (event: { detail: unknown }) => void
  >();
  const show = jest
    .fn<(...args: unknown[]) => Promise<void>>()
    .mockImplementation(() => {
      if (locationContext)
        windowListeners.get("crowdmapreview:locations")?.({
          detail: locationContext,
        });
      return Promise.resolve();
    });
  const focus = jest.fn<(_room: number) => boolean>().mockReturnValue(true);
  const fetch = jest
    .fn<(url: string, options?: { body?: string }) => Promise<unknown>>()
    .mockImplementation((url) =>
      Promise.resolve({
        ok: true,
        headers: { get: () => initialRawVersion },
        json: () =>
          Promise.resolve(
            url.startsWith("change/review-upstream")
              ? { id: "review", upstreamVersion: "v2", reconciliation: [] }
              : reportList.map((report) => ({ ...report })),
          ),
      }),
    );
  const downloadAnchor = {
    href: "",
    download: "",
    click: jest.fn(),
    remove: jest.fn(),
  };
  const appendToBody = jest.fn<(anchor: typeof downloadAnchor) => void>();
  const createObjectURL = jest.fn<(blob: Blob) => string>().mockReturnValue("blob:map");
  const revokeObjectURL = jest.fn<(url: string) => void>();
  const setTimeout = jest.fn<(callback: () => void, delay: number) => number>();
  runInNewContext(
    source.replace(/^import .*;\n/u, "").replace("void loadChanges();", ""),
    {
      model,
      document: {
        querySelector: element,
        querySelectorAll: () => [],
        body: { appendChild: appendToBody },
        createElement: (tag: string) => tag === "a" ? downloadAnchor : new Element(),
        createTextNode: (text: string) =>
          Object.assign(new Element(), { textContent: text }),
      },
      Option: Element,
      window: {
        CrowdmapReviewMap: { show, focus },
        confirm: jest.fn(() => true),
        addEventListener: (
          name: string,
          listener: (event: { detail: unknown }) => void,
        ) => {
          windowListeners.set(name, listener);
        },
        clearTimeout: jest.fn(),
        setTimeout,
      },
      URL: { createObjectURL, revokeObjectURL },
      fetch,
    },
  );
  await element("#refresh").click();
  return {
    element, show, focus, fetch, downloadAnchor, appendToBody,
    createObjectURL, revokeObjectURL, setTimeout,
  };
}

function card(element: (selector: string) => Element, id: string) {
  const descendants = (root: Element): Element[] =>
    root.children.flatMap((child) => [child, ...descendants(child)]);
  const result = descendants(element("#change-list")).find(
    (item) => item.dataset.changeId === id,
  );
  if (!result) throw new Error("Missing report card: " + id);
  return result;
}

test("initial preview includes all reports and clicking reports only focuses the loaded map", async () => {
  const { element, show, focus, fetch } = await review();
  expect(show.mock.calls[0][0]).toEqual([]);
  expect(show.mock.calls[0][1]).toEqual(reports);
  expect(show.mock.calls[0][4]).toBe(true);
  expect(show.mock.calls[0][5]).toBe("v1");
  expect(element("#preview-title").textContent).toBe("All pending reports");
  const secondCard = card(element, "b");
  await secondCard.children[1].click();
  expect(card(element, "b")).toBe(secondCard);
  await card(element, "a").children[1].click();
  expect(focus.mock.calls).toEqual([[2], [1]]);
  expect(show).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toBe("change?timesSeen=0");
});

test("checkboxes do not reload maps; explicit subset and all previews control included reports", async () => {
  const { element, show } = await review();
  const checkbox = card(element, "a").children[0];
  const focusOptions = element("#report-focus").children;
  checkbox.checked = true;
  await checkbox.click();
  expect(card(element, "a").children[0]).toBe(checkbox);
  expect(element("#report-focus").children).toBe(focusOptions);
  expect(show).toHaveBeenCalledTimes(1);
  await element("#show-selected").click();
  expect(show.mock.calls[1][0]).toEqual(["a"]);
  await card(element, "b").children[1].click();
  expect(show).toHaveBeenCalledTimes(2);
  expect(element("#preview-title").textContent).toBe("Selected reports");
  await element("#show-all").click();
  expect(show.mock.calls[2][0]).toEqual([]);
  expect(show.mock.calls[2][1]).toEqual(reports);
  expect(show.mock.calls[2][4]).toBe(true);
  expect(element("#selected-count").textContent).toBe("1");
});

test("selected map download sends large selections in the request body", async () => {
  const reportList = Array.from({ length: 825 }, (_, index) => ({
    ...reports[0],
    changeId: "report-" + String(index),
    roomNumber: index + 1,
  }));
  const { element, fetch } = await review(reportList);
  for (const checkbox of element("#change-list").querySelectorAll(".change-select")) {
    checkbox.checked = true;
    await checkbox.click();
  }

  fetch.mockResolvedValueOnce({ ok: false, status: 413 });
  await element("#download-selected").click();
  const [url, options] = fetch.mock.lastCall ?? [];
  expect(url).toBe("map");
  expect(options).toMatchObject({ method: "POST" });
  expect(JSON.parse(options?.body ?? "{}")).toEqual({
    format: "binary",
    timesSeen: 0,
    include: reportList.map((report) => report.changeId),
  });
  expect(element("#notice").textContent).toContain("Select fewer reports");
});

test("successful map downloads use the returned binary and clean up the object URL", async () => {
  const {
    element, fetch, downloadAnchor, appendToBody, createObjectURL,
    revokeObjectURL, setTimeout,
  } = await review();
  const checkbox = card(element, "a").children[0];
  checkbox.checked = true;
  await checkbox.click();
  const bytes = Uint8Array.of(0, 128, 255);
  fetch.mockResolvedValueOnce(
    new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } }),
  );
  await element("#download-selected").click();

  expect(createObjectURL).toHaveBeenCalledTimes(1);
  const [[blob]] = createObjectURL.mock.calls;
  expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
  expect(downloadAnchor).toMatchObject({
    href: "blob:map",
    download: "crowdmap-selected.map",
  });
  expect(appendToBody).toHaveBeenCalledWith(downloadAnchor);
  expect(downloadAnchor.click).toHaveBeenCalledTimes(1);
  expect(downloadAnchor.remove).toHaveBeenCalledTimes(1);
  expect(appendToBody.mock.invocationCallOrder[0]).toBeLessThan(
    downloadAnchor.click.mock.invocationCallOrder[0],
  );
  expect(downloadAnchor.click.mock.invocationCallOrder[0]).toBeLessThan(
    downloadAnchor.remove.mock.invocationCallOrder[0],
  );
  expect(revokeObjectURL).not.toHaveBeenCalled();
  const cleanup = setTimeout.mock.calls.find(([, delay]) => delay === 60000);
  expect(cleanup).toBeDefined();
  cleanup?.[0]();
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:map");
});

test("focusing a staged report retains the reviewed selection and apply eligibility", async () => {
  const { element, show } = await review();
  element("#api-key").value = "admin-key";
  await element("#stage-upstream").click();
  expect(element("#show-all").disabled).toBe(true);
  const selectedCard = card(element, "a");
  const checkbox = selectedCard.children[0];
  const badge = selectedCard.children[1].children[0].children[2].children.find(
    (item) => item.textContent === "Will be discarded",
  );
  checkbox.checked = true;
  await checkbox.click();
  expect(card(element, "a")).toBe(selectedCard);
  expect(badge?.textContent).toBe("Selected to keep");
  expect(element("#apply-update").disabled).toBe(true);
  await element("#show-selected").click();
  expect(show.mock.calls[2][0]).toEqual(["a"]);
  expect(show.mock.calls[2][3]).toBe("review");
  expect(element("#apply-update").disabled).toBe(false);
  await card(element, "b").children[1].click();
  expect(show).toHaveBeenCalledTimes(3);
  expect(element("#apply-update").disabled).toBe(false);
});

test("staged selections stay consistent when the initial map preview fails", async () => {
  const { element, show } = await review();
  element("#api-key").value = "admin-key";
  const firstCheckbox = card(element, "a").children[0];
  firstCheckbox.checked = true;
  await firstCheckbox.click();
  show.mockRejectedValueOnce(new Error("Map request failed"));
  await element("#stage-upstream").click();

  expect(element("#notice").textContent).toBe("Map request failed");
  expect(card(element, "a").children[0].checked).toBe(false);
  expect(element("#report-focus").disabled).toBe(true);

  const secondCard = card(element, "b");
  secondCard.children[0].checked = true;
  await secondCard.children[0].click();
  expect(element("#selected-count").textContent).toBe("1");
  expect(element("#report-focus").disabled).toBe(false);
  expect(secondCard.children[1].children[0].children[2].children).toEqual(
    expect.arrayContaining([expect.objectContaining({ textContent: "Selected to keep" })]),
  );
  await element("#show-selected").click();
  expect(show.mock.lastCall?.[0]).toEqual(["b"]);
});

test("a failed refresh after Apply leaves no stale reports available for selection", async () => {
  const { element, fetch } = await review();
  element("#api-key").value = "admin-key";
  await element("#stage-upstream").click();
  fetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({}) });
  fetch.mockRejectedValueOnce(new Error("Queue request failed"));
  await element("#apply-update").click();

  expect(element("#notice").textContent).toBe("Queue request failed");
  expect(element("#change-list").querySelectorAll(".change-select")).toHaveLength(0);
  expect(element("#report-focus").disabled).toBe(true);
  expect(element("#delete-selected").disabled).toBe(true);
});

test("absent-room reports and room jumps explain the current preview without fetching maps", async () => {
  const { element, show, focus } = await review();
  await element("#show-baseline").click();
  focus.mockReturnValue(false);
  await card(element, "b").children[1].click();
  expect(element("#notice").textContent).toContain(
    "Room 2 is absent from both preview maps",
  );
  expect(element("#room-diff-summary").children[1].textContent).toContain(
    "absent from both preview maps",
  );
  element("#report-focus").value = "2";
  element("#report-focus").listeners.get("change")?.();
  expect(focus).toHaveBeenCalledTimes(2);
  expect(show).toHaveBeenCalledTimes(2);
});

test("reports without room targets inspect their values without moving or reloading maps", async () => {
  const nonRoomReports = [
    {
      changeId: "area",
      type: "rename-area",
      areaId: 7,
      name: "New area name",
      reporters: 1,
    },
    {
      changeId: "label",
      type: "set-map-label",
      areaId: 7,
      labelId: 2,
      text: "New label",
      reporters: 1,
    },
    {
      changeId: "data",
      type: "set-map-user-data",
      key: "source",
      value: "survey",
      reporters: 1,
    },
  ];
  const { element, show, focus } = await review(nonRoomReports);
  for (const report of nonRoomReports) {
    const button = card(element, report.changeId).children[1];
    expect(button.setAttribute).toHaveBeenCalledWith(
      "aria-label",
      expect.stringMatching(/^Inspect /u),
    );
    await button.click();
    expect(element("#room-diff-summary").children[0].textContent).not.toContain(
      "undefined",
    );
    expect(element("#room-diff-title").textContent).toBe(
      model.typeLabel(report.type),
    );
    expect(element("#room-diff-summary").children[1].textContent).toContain(
      "no room target",
    );
    expect(element("#room-diff-details").hidden).toBe(false);
    expect(
      element("#room-diff-details")
        .children.map((row) => row.textContent)
        .join(" "),
    ).toContain(report.name ?? report.text ?? report.value);
  }
  expect(focus).not.toHaveBeenCalled();
  expect(show).toHaveBeenCalledTimes(1);
});

test("review deletes selected changes collectively and shows their support counts", async () => {
  const supported = [{ ...reports[0], reporters: 2 }, reports[1]];
  const { element, fetch } = await review(supported);
  const selected = card(element, "a");
  const badges = selected.children[1].children[0].children[2];
  expect(
    badges.children.some((badge) => badge.textContent === "2 reporters"),
  ).toBe(true);
  expect(
    selected.children.some((child) =>
      child.children[0]?.textContent.startsWith("Current observations"),
    ),
  ).toBe(false);
  element("#api-key").value = "admin-key";
  selected.children[0].checked = true;
  await selected.children[0].click();
  await element("#delete-selected").click();
  const submission = fetch.mock.calls.find(
    (call) => call[0] === "change/delete",
  );
  expect(JSON.parse(submission?.[1]?.body ?? "{}")).toEqual({
    changeIds: ["a"],
  });
  expect(
    fetch.mock.calls.some((call) => call[0] === "change/observations"),
  ).toBe(false);
});

test("area and room groups preserve collapsed state across filtering and refresh", async () => {
  const { element } = await review(reports, {
    loaded: true,
    areas: new Map([[7, { name: "Garden" }]]),
    rooms: new Map([
      [1, { areaId: 7, name: "Gate" }],
      [2, { areaId: 7, name: "Path" }],
    ]),
  });
  const area = () =>
    element("#change-list").querySelectorAll(".change-area")[0];
  const rooms = () => element("#change-list").querySelectorAll(".change-room");
  expect(area().children[0].children[0].textContent).toBe("Area 7 · Garden");
  expect(rooms()[0].children[0].children[0].textContent).toContain(
    "Room 1 · Gate",
  );
  expect(area().open).toBe(true);
  expect(rooms().every((room) => room.open)).toBe(true);
  area().open = false;
  rooms()[0].open = false;
  element("#search").value = "Second";
  element("#search").listeners.get("input")?.();
  expect(area().open).toBe(false);
  expect(rooms()).toHaveLength(1);
  expect(rooms()[0].open).toBe(true);
  element("#search").value = "";
  element("#search").listeners.get("input")?.();
  expect(rooms()[0].open).toBe(false);
  expect(rooms()[1].open).toBe(true);
  await element("#refresh").click();
  expect(area().children[0].children[0].textContent).toBe("Area 7 · Garden");
  expect(rooms()[0].children[0].children[0].textContent).toContain(
    "Room 1 · Gate",
  );
  expect(area().open).toBe(false);
  expect(rooms()[0].open).toBe(false);
  area().open = true;
  rooms()[0].open = true;
  await card(element, "a").children[0].click();
  expect(area().open).toBe(true);
  expect(rooms()[0].open).toBe(true);
});

function knownLocationContext(): model.ReviewLocationContext {
  return {
    loaded: true,
    areas: new Map([[7, { name: "Garden" }]]),
    rooms: new Map([
      [1, { areaId: 7, name: "Gate" }],
      [2, { areaId: 7, name: "Path" }],
    ]),
  };
}

test("failed same-baseline refresh retains location labels and collapse state", async () => {
  const { element, show } = await review(reports, knownLocationContext());
  const area = () =>
    element("#change-list").querySelectorAll(".change-area")[0];
  const room = () =>
    element("#change-list").querySelectorAll(".change-room")[0];
  area().open = false;
  room().open = false;
  show.mockRejectedValueOnce(new Error("Map request failed"));
  await element("#refresh").click();
  expect(element("#notice").textContent).toBe("Map request failed");
  expect(area().children[0].children[0].textContent).toBe("Area 7 · Garden");
  expect(room().children[0].children[0].textContent).toContain("Room 1 · Gate");
  expect(area().open).toBe(false);
  expect(room().open).toBe(false);
});

test.each([
  ["v1", "v2"],
  ["v1", ""],
  ["", "v1"],
  ["", ""],
])(
  "failed refresh clears stale context when baseline versions are %s → %s",
  async (previousVersion, nextVersion) => {
    const { element, fetch, show } = await review(
      reports,
      knownLocationContext(),
      previousVersion,
    );
    fetch.mockResolvedValueOnce({
      ok: true,
      headers: { get: () => nextVersion },
      json: () => Promise.resolve(reports),
    });
    show.mockRejectedValueOnce(new Error("Map request failed"));
    await element("#refresh").click();
    const area = element("#change-list").querySelectorAll(".change-area")[0];
    expect(area.children[0].children[0].textContent).toBe(
      "Rooms with unknown area",
    );
    expect(element("#notice").textContent).toBe("Map request failed");
  },
);

test("failed refresh exiting staged review clears upstream location context", async () => {
  const context = knownLocationContext();
  const { element, show } = await review(reports, context);
  context.areas?.set(7, { name: "Upstream garden" });
  element("#api-key").value = "admin-key";
  await element("#stage-upstream").click();
  const area = () =>
    element("#change-list").querySelectorAll(".change-area")[0];
  expect(area().children[0].children[0].textContent).toBe(
    "Area 7 · Upstream garden",
  );
  show.mockRejectedValueOnce(new Error("Map request failed"));
  await element("#refresh").click();
  expect(area().children[0].children[0].textContent).toBe(
    "Rooms with unknown area",
  );
  expect(element("#notice").textContent).toBe("Map request failed");
});
