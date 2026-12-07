const probePhoto = "2a6f3c9ec1f95c";
const opportunities = [
  "motives",
  "events",
  "stores",
  "partners",
  "results",
  "venues",
  "campaigns",
  "ipEvents",
  "items",
  "signals",
];
export const release = {
  baseline: "uplift-20261202-1",
  revision: "uplift-20261202-2",
  prod: "https://auspex-ai.cn",
  probePhoto,
  routes: [
    "/merch",
    ...opportunities.slice(0, 5).map((v) => "/opportunities?view=" + v),
    "/uplift?view=forecast",
    "/uplift?view=data",
  ],
  apiRoutes: [
    "/api/merch/photo/" + probePhoto,
    "/api/merch/photo/" + probePhoto + "?size=thumb",
    "/api/merch/workbook",
    ...opportunities.map((group) => "/api/opportunities/" + group),
    ...["status", "import", "freeze", "labels", "stock", "reviews", "benchmarks", "targets"].map(
      (op) => "/api/uplift/" + op,
    ),
  ],
  retiredRoutes: ["/api/opportunity-access"],
  routeMarkers: { opportunities: ["859614", "1223153545"] },
  bundleMarkers: ["linlee-ref-c688c10760c8e5", "linlee-macau-samdang", "linlee-b0h1s7i551"],
};
