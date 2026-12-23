import { afterEach, beforeEach, expect, test } from "@jest/globals";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import request from "supertest";
import { app } from "../src/app.js";
import { config } from "../src/config/values.js";
import { iocContainer } from "../src/ioc/ioc.js";
import { SponsorshipService } from "../src/services/sponsorshipService.js";
import { setupChangeServiceMock } from "./setup/iocSetup.js";

beforeEach(() => {
  setupChangeServiceMock();
});

const sponsorshipConfig = { ...config };

afterEach(() => {
  Object.assign(config, sponsorshipConfig);
});

test("getChanges returns empty array when no changes", async () => {
  await request(app)
    .get("/change")
    .expect(200)
    .expect((res) => {
      expect(res.body).toEqual([]);
    });
});

test("the version endpoint returns the baseline version when no changes", async () => {
  await request(app)
    .get("/map/version?timesSeen=0")
    .expect(200)
    .expect((res) => {
      expect(res.body).toEqual("466.T1PNoYwrqgwDVLtfmj7L5e0Sq02OEbqHPC8RFhICuUU");
    });
});

test("the map endoint returns the baseline JSON map when no changes and JSONis requested", async () => {
  await request(app)
    .get("/map?timesSeen=0&format=json")
    .expect(200)
    .expect("Content-Type", "application/json; charset=utf-8")
    .expect((res) => {
      expect(res.body).toMatchSnapshot();
    });
});

test("the map endoint returns the baseline binary map when no changes and binary is requested", async () => {
  await request(app)
    .get("/map?timesSeen=0&format=binary")
    .expect(200)
    .expect("Content-Type", "application/octet-stream")
    .expect((res) => {
      expect(res.body).toBeDefined();
    });
});

test("POST /map streams a binary map with a selection too large for a URL", async () => {
  for (const roomNumber of [1, 2]) {
    await request(app)
      .post("/change")
      .send({ type: "room-name", roomNumber, name: "Renamed", reporter: "Mapper" })
      .expect(201);
  }
  const queue = await request(app).get("/change?timesSeen=0").expect(200);
  const [selected] = queue.body as { changeId: string }[];
  const version = await request(app)
    .get("/map/version")
    .query({ timesSeen: 0, include: [selected.changeId] })
    .expect(200);
  const expectedVersion = version.body as string;
  expect(expectedVersion).not.toBe(queue.headers["x-map-version"]);
  const include = [
    selected.changeId,
    ...Array.from({ length: 824 }, (_, index) =>
      "01900000-0000-7000-8000-" + String(index).padStart(12, "0"),
    ),
  ];
  await request(app)
    .post("/map")
    .send({ timesSeen: 0, format: "binary", include, expectedVersion })
    .expect(200)
    .expect("Content-Type", "application/octet-stream")
    .expect("Content-Disposition", "attachment; filename=map")
    .expect("X-Map-Version", expectedVersion);
});

test("POST /map reports an oversized selection as HTTP 413", async () => {
  const include = Array.from({ length: 2700 }, (_, index) =>
    "01900000-0000-7000-8000-" + String(index).padStart(12, "0"),
  );
  await request(app)
    .post("/map")
    .send({ timesSeen: 0, format: "binary", include })
    .expect(413, { message: "Request body exceeds the size limit." });
});

test("the map endpoint returns the map version in the header", async () => {
  await request(app)
    .get("/map?timesSeen=0&format=json")
    .expect(200)
    .expect("X-Map-Version", "466.T1PNoYwrqgwDVLtfmj7L5e0Sq02OEbqHPC8RFhICuUU");
});

test("GET /docs returns the Swagger UI", async () => {
  await request(app)
    .get("/docs/")
    .expect(200)
    .expect("Content-Type", "text/html; charset=utf-8");
});

test("GET /review.html returns the change review UI", async () => {
  await request(app)
    .get("/review.html")
    .expect(200)
    .expect("Content-Type", "text/html; charset=utf-8")
    .expect((res) => {
      expect(res.text).toContain("Review pending changes");
      expect(res.text).toContain("javascripts/review-model.js");
      expect(res.text).toContain("javascripts/review.js");
    });
});

test("GET /help.html explains the crowdmap service and mapping-client configuration", async () => {
  await request(app)
    .get("/help.html")
    .expect(200)
    .expect("Content-Type", "text/html; charset=utf-8")
    .expect((res) => {
      expect(res.text).toContain("A shared map, built from small reports");
      expect(res.text).toContain(
        "GET /map?format=binary&amp;timesSeen=2&amp;reporter=river-scout",
      );
      expect(res.text).toContain(
        "GET /map/version?timesSeen=2&amp;reporter=river-scout",
      );
      expect(res.text).toMatch(
        /plus reports made with the supplied\s+pseudonym/u,
      );
      expect(res.text).toContain("POST /change");
      expect(res.text).toContain("mconfig mapsource service");
      expect(res.text).toContain("Set up the IRE Mapping Script");
      expect(res.text).not.toContain("Preview documentation");
      expect(res.text).toContain("mconfig crowdmapserviceurl");
    });
});

test("GET /privacy.html renders the privacy notice", async () => {
  await request(app)
    .get("/privacy.html")
    .expect(200)
    .expect("Content-Type", "text/html; charset=utf-8")
    .expect((res) => {
      expect(res.text).toContain("Privacy Policy");
      expect(res.text).not.toContain("{{privacy-");
    });
});

test("sponsorship endpoints are unavailable without a Ko-fi profile", async () => {
  await request(app).get("/sponsor.html").expect(302).expect("Location", "/contribute.html");
  await request(app).get("/contribute.html").expect(200).expect((res) => {
    expect(res.text).toContain("Contribute to the service");
    expect(res.text).toContain("Star the crowdmap service on GitHub");
  });
  await request(app).get("/sponsorship/progress").expect(404);
  await request(app)
    .get("/")
    .expect(200)
    .expect((res) => {
      expect(res.text).toContain('href="contribute.html"');
    });
});

test("Ko-fi webhook accepts only verified supported URL-encoded payments", async () => {
  const received: unknown[] = [];
  Object.assign(config, {
    kofiProfileUrl: "https://ko-fi.com/crowdmap",
    kofiMonthlyGoal: 20,
    kofiCurrency: "USD",
    kofiWebhookToken: "secret",
  });
  iocContainer.rebind<SponsorshipService>(SponsorshipService).toConstantValue({
    isEnabled: () => true,
    getProgress: () => Promise.resolve(undefined),
    recordPayment: (payment) => {
      received.push(payment);
      return Promise.resolve();
    },
  } as SponsorshipService);
  const event = {
    verification_token: "secret",
    kofi_transaction_id: "payment-1",
    timestamp: "2026-09-11T12:00:00Z",
    type: "Donation",
    amount: "2.50",
    currency: "USD",
  };
  await request(app)
    .post("/sponsorship/webhook/kofi")
    .type("form")
    .send({ data: JSON.stringify(event) })
    .expect(200);
  await request(app)
    .post("/sponsorship/webhook/kofi")
    .type("form")
    .send({ data: JSON.stringify({ ...event, verification_token: "wrong" }) })
    .expect(200);
  await request(app)
    .post("/sponsorship/webhook/kofi")
    .type("form")
    .send({ data: "not json" })
    .expect(200);
  await request(app)
    .post("/sponsorship/webhook/kofi")
    .type("form")
    .send({ data: JSON.stringify({ ...event, type: "Shop Order" }) })
    .expect(200);
  expect(received).toHaveLength(1);
});

test("GET / returns the current map explorer with a configurable report threshold", async () => {
  await request(app)
    .get("/")
    .expect(200)
    .expect("Content-Type", "text/html; charset=utf-8")
    .expect((res) => {
      expect(res.text).toContain("javascripts/map-explorer/index.min.css");
      expect(res.text).toContain("javascripts/map-explorer-config.js");
      expect(res.text).toContain("javascripts/map-explorer/index.min.js");
      expect(res.text).toContain('id="times-seen"');
    });
});

test("GET /javascripts/map-explorer-config.js configures the binary map source", async () => {
  await request(app)
    .get("/javascripts/map-explorer-config.js")
    .expect(200)
    .expect("Content-Type", /javascript/u)
    .expect((res) => {
      expect(res.text).toContain("map?format=binary&timesSeen=");
      expect(res.text).toContain("URLSearchParams");
    });
});

test("the explorer config reads the report threshold from the URL without browser storage", async () => {
  const source = await readFile(
    new URL("../website/javascripts/map-explorer-config.js", import.meta.url),
    "utf8",
  );
  const window: {
    MAP_CONFIG?: { mapUrl: string };
    location: { search: string };
  } = {
    location: { search: "?timesSeen=3" },
  };

  runInNewContext(source, {
    JSON,
    Number,
    document: { querySelector: () => null },
    encodeURIComponent,
    URLSearchParams,
    window,
  });
  expect(window.MAP_CONFIG?.mapUrl).toBe("map?format=binary&timesSeen=3");
});

test("the explorer config still initializes without a threshold control", async () => {
  const source = await readFile(
    new URL("../website/javascripts/map-explorer-config.js", import.meta.url),
    "utf8",
  );
  const window: {
    MAP_CONFIG?: { mapUrl: string };
    location: { search: string };
  } = {
    location: { search: "" },
  };

  expect(() => {
    runInNewContext(source, {
      JSON,
      Number,
      document: { querySelector: () => null },
      encodeURIComponent,
      URLSearchParams,
      window,
    });
  }).not.toThrow();
  expect(window.MAP_CONFIG?.mapUrl).toBe("map?format=binary&timesSeen=0");
});

test("the explorer config keeps an invalid threshold out of the URL", async () => {
  const source = await readFile(
    new URL("../website/javascripts/map-explorer-config.js", import.meta.url),
    "utf8",
  );
  let assigned: URL | undefined;
  let onChange: (() => void) | undefined;
  const input = {
    value: "",
    addEventListener(event: string, listener: () => void) {
      if (event === "change") onChange = listener;
    },
  };

  runInNewContext(source, {
    JSON,
    Number,
    document: { querySelector: () => input },
    encodeURIComponent,
    URL,
    URLSearchParams,
    window: {
      location: {
        search: "",
        href: "https://example.test/",
        assign: (url: URL) => (assigned = url),
      },
    },
  });

  input.value = "-1";
  expect(() => onChange?.()).not.toThrow();
  expect(input.value).toBe("0");
  expect(assigned).toBeUndefined();
});

test("the explorer config prevents threshold form submission and updates the URL", async () => {
  const source = await readFile(
    new URL("../website/javascripts/map-explorer-config.js", import.meta.url),
    "utf8",
  );
  let assigned: URL | undefined;
  let onSubmit: ((event: { preventDefault: () => void }) => void) | undefined;
  let prevented = false;
  const form = {
    addEventListener(
      event: string,
      listener: (event: { preventDefault: () => void }) => void,
    ) {
      if (event === "submit") onSubmit = listener;
    },
  };
  const input = {
    form,
    value: "",
    addEventListener: () => undefined,
  };

  runInNewContext(source, {
    JSON,
    Number,
    document: { querySelector: () => input },
    encodeURIComponent,
    URL,
    URLSearchParams,
    window: {
      location: {
        search: "",
        href: "https://example.test/",
        assign: (url: URL) => (assigned = url),
      },
    },
  });

  input.value = "3";
  onSubmit?.({ preventDefault: () => (prevented = true) });

  expect(prevented).toBe(true);
  expect(assigned?.searchParams.get("timesSeen")).toBe("3");
});

test("GET /javascripts/map-explorer/index.min.js serves the packaged explorer", async () => {
  await request(app)
    .get("/javascripts/map-explorer/index.min.js")
    .expect(200)
    .expect("Content-Type", /javascript/u)
    .expect("Cache-Control", /max-age=3600/u)
    .expect((res) => {
      expect(res.text).not.toHaveLength(0);
    });
});

test("GET /unknown-path returns 404 Not Found", async () => {
  await request(app)
    .get("/unknown-path")
    .expect(404)
    .expect("Content-Type", "application/json; charset=utf-8")
    .expect((res) => {
      expect(res.body).toEqual({
        message: "Not Found",
      });
    });
});
