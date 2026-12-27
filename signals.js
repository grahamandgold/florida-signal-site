/*!
 * Florida Signal — SignalV1
 * Source-neutral Signal model + adapters + eligibility + intelligence + bounded read-only service.
 * Consumed by: Live Signals Map, Signal Cards, Data Desk, editorial review queue.
 *
 * RULES ENFORCED HERE
 *  - Event dates over pull dates. Never present a fetch time as a record date.
 *  - No source, no claim. Every Signal keeps source_name + source_record_id (+ url when the source offers one).
 *  - Preliminary != verified. PRELIMINARY renders only with a visible badge.
 *  - Conflicting values are preserved and flagged (CONFLICT), never silently merged, never public.
 *  - Deterministic facts only. Prose is a presentation layer over evidence that already exists in the record.
 *  - A filing is a filing; an application is an application. Never imply construction, damage, or intent.
 */
(function (global) {
  "use strict";

  var SIGNAL_VERSION = "SignalV1";

  var STATUS = { PRELIMINARY: "PRELIMINARY", VERIFIED: "VERIFIED", CONFLICT: "CONFLICT", NEEDS_REVIEW: "NEEDS_REVIEW" };
  var REVIEW = { NEW: "NEW", REVIEWING: "REVIEWING", HOLD: "HOLD", APPROVED: "APPROVED", REJECTED: "REJECTED", NEEDS_MORE_REPORTING: "NEEDS_MORE_REPORTING" };

  // Map layers. These are PRODUCT layers, not a claim that each is a separate source system.
  var LAYER = {
    DEVELOPMENT: "development",
    HIGH_VALUE: "high-value",
    DEMOLITION: "demolition",
    STORM: "storm",
    FAA: "faa",
    ENVIRONMENTAL: "environmental",
    DEED: "deed",
    EASEMENT: "easement"
  };

  var LAYER_LABEL = {
    "development": "Development",
    "high-value": "High-value activity",
    "demolition": "Demolition",
    "storm": "Storm",
    "faa": "FAA / Cranes",
    "environmental": "Environmental",
    "deed": "Property transfers",
    "easement": "Easements"
  };

  var LAYER_COLOR = {
    "development": "#00b8dc",
    "high-value": "#071b32",
    "demolition": "#ff6d3a",
    "storm": "#1767ff",
    "faa": "#7d3cc4",
    "environmental": "#0f9d76",
    "deed": "#b8860b",
    "easement": "#8a6d1f"
  };

  // Primary map categories, organised around what a user is trying to find rather than which
  // agency published the record. A family with no connected source is declared "planned" so the
  // map never presents an empty category as though it were fully covered.
  var SOURCE_FAMILIES = [
    { key: "development",     label: "Development",    layers: ["development", "high-value", "demolition", "storm"], status: "live" },
    { key: "property-money",  label: "Property & Money", layers: ["deed", "easement"], status: "live" },
    { key: "environment",     label: "Environment",    layers: ["environmental"], status: "live" },
    { key: "skyline",         label: "Skyline",        layers: ["faa"], status: "live" },
    { key: "government",      label: "Government",     layers: [], status: "planned",
      note: "Meeting agendas and municipal actions are not connected yet." },
    { key: "risk-legal",      label: "Risk & Legal",   layers: [], status: "planned",
      note: "Mortgages, liens, lis pendens and judgments are not map-eligible: the Clerk's public files carry no parcel identifier for them." }
  ];

  // U.S. Census Bureau TIGERweb, State_County/MapServer/1, GEOID 12011.
  // WGS84 exterior ring, Dec. 13, 2026. Store every vertex as integer microdegree
  // deltas. Index edges by latitude to avoid scanning the ring for every marker.
  // The upstream in_broward flag is a bounding box, not a county determination.
  var BROWARD_BOX = { minLat:25.95675, maxLat:26.355547, minLon:-80.881285, maxLon:-80.015276 };
  var countyEdges = (function (deltas) {
    var x=0, y=0, bins=Object.create(null);
    for (var i=0; i<deltas.length; i+=2) {
      var x0=x, y0=y;
      x+=deltas[i]; y+=deltas[i+1];
      if (!i || y0===y) continue;
      var edge=[x0,y0,x,y];
      for(var band=Math.floor(Math.min(y0,y)/10000); band<=Math.floor(Math.max(y0,y)/10000); band++){
        (bins[band] || (bins[band]=[])).push(edge);
      }
    }
    return bins;
  })([
    -80190839,25973228,450,4,3669,93,321,9,121,3,70,2,572,14,190,6,93,1,278,2,92,2,
    128,1,382,5,127,2,66,1,196,4,65,2,249,6,746,21,248,8,16,1,70,6,
    67,6,457,41,152,14,123,2,367,8,122,3,181,-10,136,-1,94,-1,313,-8,180,-5,
    378,0,1134,0,338,0,4118,76,32,18,10,2,23,3,35,0,22,0,16,0,47,0,
    15,0,46,0,135,0,45,0,74,0,62,0,98,1,699,7,233,3,1293,-1,3879,0,
    1292,0,151,40,96,27,246,67,40,11,31,9,186,50,135,42,197,62,216,-2,140,0,
    548,16,1644,48,547,17,406,11,1217,35,405,12,409,10,1226,31,408,11,109,3,324,8,
    108,4,101,3,150,4,102,2,754,20,251,8,23,0,69,2,22,1,186,5,556,15,
    185,6,215,6,645,18,215,6,92,4,273,11,91,5,219,9,655,29,218,10,86,1,
    255,3,85,2,60,1,40,0,20,1,189,3,90,1,99,2,303,13,908,38,302,14,
    20,0,57,2,19,1,414,14,1240,41,413,15,43,-11,117,11,39,1,40,-2,47,-2,
    139,-6,46,-1,22,-1,654,29,661,31,140,6,124,5,42,2,327,1,899,2,250,22,
    624,3,174,7,174,7,1376,165,8076,190,67,2,115,0,5,-758,709,10,2742,107,2336,92,
    4201,165,44,68,41,64,1,11,22,263,15,191,270,11,172,11,360,3,126,3,264,7,
    349,10,722,19,245,7,398,12,1016,28,261,5,103,3,465,12,919,30,1936,62,132,10,
    719,4,1513,43,1076,41,48758,1377,1054,30,103,771,190,1100,220,1460,240,1830,250,1090,390,2040,
    180,1120,40,370,130,1120,80,750,90,1120,70,1310,10,940,20,1120,-20,1090,-40,910,450,4510,
    50,550,60,760,60,930,30,750,20,750,50,2860,270,2420,30,330,40,500,510,5450,30,320,
    40,670,620,8570,380,4980,20,470,20,160,330,5220,70,750,510,5800,380,4000,840,5770,100,750,
    80,750,70,570,110,1320,50,760,460,8750,600,6750,50,530,60,910,20,560,250,510,390,880,
    290,710,290,710,410,1070,510,1390,620,1720,480,1440,470,1660,370,1480,350,1680,320,1860,240,1880,
    140,1510,50,760,20,380,20,380,20,930,10,1340,-50,1700,-100,1510,-140,1510,-120,930,150,750,
    220,1110,180,1110,210,1490,200,2050,100,1880,20,930,100,6650,670,5490,190,1640,140,1100,110,1300,
    60,1090,40,1110,90,4190,670,5600,820,4900,1862,9540,748,3830,140,750,180,1120,180,1310,180,1700,
    90,1320,150,2800,90,910,110,550,240,1240,190,1080,170,1190,730,1730,330,870,440,1230,500,1600,
    560,2030,300,1290,370,1870,290,1880,190,1700,150,2090,50,2090,-60,2270,-170,2280,-280,2260,-120,760,
    340,1070,350,1270,230,910,260,1090,220,1110,114,691,146,599,320,1680,240,1690,170,1510,90,1130,
    160,730,280,1110,210,920,310,1480,300,1870,200,1110,520,1250,740,1980,600,1830,510,1840,480,2050,
    350,1870,250,1700,200,1890,100,1330,370,680,530,1030,920,1900,890,2110,540,1430,550,1630,390,1270,
    200,740,320,1280,330,1480,330,1870,240,1680,180,1690,80,1320,33,963,37,717,0,930,-30,1490,
    -30,1300,230,1290,240,1670,170,1490,110,1670,60,1500,140,6630,140,1670,430,3460,140,1130,120,1510,
    80,1710,20,1710,520,4830,60,550,6804,32176,-10638,0,-31916,0,-10639,0,-918,0,-1106,0,-1652,0,
    -919,0,-334,18,-1004,57,-335,19,-98,-18,-429,-76,-452,-29,-17,-17,-55,5,-969,-25,-44,-4,
    -147,3,-829,-32,-1606,-78,-179,178,-202,-29,-173,-24,-585,-90,-17,-1,-54,-2,-19,0,-772,29,
    -39,11,-254,11,-118,-4,-358,-11,-119,-3,-160,-5,-483,-12,-161,-4,-285,-8,-858,-21,-286,-6,
    -345,-7,-784,-16,-254,-4,-346,-6,-260,0,-780,0,-261,1,-74,0,-222,0,-74,0,-2,16,
    -87,82,-51,48,-189,187,-46,59,-84,108,-55,70,-5,12,-104,261,-6,27,-10,45,-3,57,
    -1,15,-73,84,-26,30,-110,151,-19,32,-31,67,-13,40,-41,121,-28,84,-11,33,-23,108,
    -12,120,-10,89,-5,44,2,73,7,44,20,136,-7,34,-17,33,-26,68,-55,196,-44,156,
    2,37,13,55,26,123,1,156,0,94,0,41,-12,145,3,36,38,184,-135,336,-119,155,
    -246,194,-596,294,-683,210,-131,61,-45,28,-90,71,-100,59,-110,44,-115,147,-50,57,-28,26,
    -103,53,-74,28,-26,28,-59,49,-163,118,-57,37,-37,9,-80,-7,-198,6,-198,-8,-128,-15,
    -91,-17,-39,7,-44,-13,-30,-10,-77,-22,-13,-6,-29,-13,-96,-53,-119,-96,-27,-22,-521,-395,
    -193,-140,-25,-17,-34,-19,-93,-68,-56,-51,-31,-22,-39,-8,-51,-16,-62,-17,-71,-33,-131,-43,
    -19,-6,-32,-18,-27,-25,-29,-27,-31,-23,-66,-40,-176,-84,-60,-48,-445,-479,-43,-46,-61,-48,
    -25,-25,-35,-65,-41,-63,-101,-112,-56,-174,-56,-136,-65,-209,-135,-342,-131,-343,-54,-97,-60,-94,
    -58,-135,-94,-161,-25,-28,-66,-40,-71,-33,-112,-36,-39,-9,-198,1,-79,5,-79,-5,-79,-18,
    -37,5,-68,39,-22,8,-14,6,-40,1,-78,13,-421,104,-155,33,-230,57,-113,33,-348,95,
    -207,140,-82,185,-129,152,-107,297,15,329,194,300,397,595,21,37,111,151,-26,69,-25,143,
    4,109,17,108,43,122,17,51,14,72,19,181,29,179,0,37,-15,108,2,72,-7,72,
    -27,301,-79,226,-123,240,-216,285,-206,241,-259,141,-176,40,-194,57,-180,36,-197,10,-1935,21,
    -408,8,-359,-2,-77,0,-595,14,-396,16,-753,2,-317,12,-165,2,-628,11,-140,-1,-302,-3,
    -232,-1,-436,4,-239,0,-303,0,-359,0,-1076,0,-360,1,-11,0,-35,0,-12,0,-308,0,
    -706,1,-219,-2,-309,-1,-20,0,-60,0,-21,0,-1202,-7,-1302,-6,-2036,2,-270,-2,-245,-1,
    -516,4,-238,-9,-204,2,-127,1,-127,1,-17,0,-284,-6,-76,-1,-37,-1,-1470,-29,-43,-1,
    -493,-8,-669,-10,-64,-1,-189,-6,-64,-1,-656,-49,-3017,9,-1122,8,-1221,2,-1531,-47,-45,-2,
    -105,-3,-195,17,-328,79,-418,9,-728,26,-342,25,-14,1,-37,11,-64,43,-35,18,-36,13,
    -39,8,-119,2,-40,-3,-78,3,-237,0,-80,-4,-75,-22,-69,-37,-37,-11,-39,2,-31,-23,
    -70,-37,-38,-2,-78,18,-197,10,-78,0,-40,4,-152,44,-71,-31,-37,-8,-159,1,-75,23,
    -79,9,-436,3,-396,-25,-205,8,-746,30,-326,-8,-348,-16,-119,-5,-197,-15,-159,12,-317,4,
    -253,-5,-223,-3,-78,-13,-45,-14,-78,15,-78,8,-445,-8,-151,-2,-1228,-22,-1704,-14,-387,0,
    -1318,0,-158,-1,-1744,-8,-1704,-1,-1664,14,-754,11,-196,-27,-238,12,-435,-16,-128,0,-1617,0,
    -419,1,-1627,-9,-1274,-23,-131,-2,-190,-4,-149,-3,-1133,7,-280,1,-2077,13,-1030,-2,-1348,9,
    -1315,4,-1013,2,-564,2,-1944,21,-533,-3,-146,-1,-813,-3,-55,-2,-683,-23,-132,-4,-675,24,
    -1245,1,-461,1,-60,14,-38,-12,-39,-6,-83,1,-33,0,-100,2,-34,1,-32,0,-74,1,
    -25,-3,-33,-2,-46,-4,-54,-4,-85,-15,-47,-2,-24,-1,-50,0,-19,1,-90,1,-520,-4,
    -31,-3,-10,-1,-108,-1,-16,0,-42,1,-1293,15,-1301,16,-1142,-19,-79,-4,-1024,-17,-335,-1,
    -927,-1,-175,-6,-76,18,-114,-8,-14,-1,-30,-2,-12,-3,-14,-3,-17,2,-113,-20,-37,12,
    -72,31,-39,9,-207,6,-70,3,-54,0,-145,0,-438,3,-146,1,-402,1,-320,2,-887,-6,
    -403,-2,-642,-5,-1929,-13,-643,-4,-153,-1,-55,0,-404,3,-154,2,-95,0,-287,3,-96,1,
    -24,0,-74,1,-25,0,-40,0,-122,0,-41,0,-128,0,-387,0,-136,1,-28,0,-46,0,
    -105,0,-35,0,-47,0,-123,0,-369,0,-123,1,-170,0,-513,0,-171,1,-431,0,-1293,2,
    -271,0,-161,1,-1165,1,-79,4,-11,0,-541,2,-225,3,-40,-3,-198,1,-401,3,-740,8,
    -79,-2,-1541,21,-347,5,-79,-2,-707,10,-79,-2,-44,2,-35,2,-342,0,-1132,3,-378,2,
    -396,1,-32,1,-47,2,-158,-3,-79,2,-546,-4,-455,-3,-429,-2,-152,-1,-198,6,-55,9,
    -62,10,-37,1,-154,-35,-40,-2,-396,5,-525,-20,-28,-1,-40,1,-141,14,-79,10,-65,20,
    -47,-15,-13,-3,-16,-3,-25,-1,-14,0,-37,-2,-34,-1,-77,-3,-45,-8,-41,5,-45,-1,
    -33,-1,-37,-2,-57,-2,-58,-2,-38,-1,-635,-22,-52,-2,-236,24,-79,20,-1062,275,-1122,343,
    -719,217,-518,156,-76,20,-372,111,-716,215,-74,25,-1077,325,-348,105,-76,19,-1425,430,-906,283,
    -2849,854,-1870,561,-298,89,-896,268,-299,90,-106,32,-310,92,-467,139,-29,9,-755,225,-418,125,
    -667,199,-250,75,-753,220,-182,54,-103,31,-717,213,-669,199,-548,162,-1388,413,-256,76,-389,116,
    -159,48,-65,0,-144,0,-55,2,-69,3,-394,119,-2623,819,-1903,594,-2439,761,-138,43,-878,274,
    -3275,1021,-845,264,-945,283,-2693,807,-6273,1880,0,-170,-1360,334,-95,28,-9488,2850,-7045,2138,-2363,718,
    -13305,3995,-44,36,-13411,3976,-167,116,-14,-227,-77,-196,5,-373,9,-808,13,-1174,0,-37,1,-44,
    13,-1065,28,-2408,160,-13749,-20,-896,-56,-214,-56,0,-322,0,-107,0,-25,0,-75,0,-25,0,
    -24,0,-35,0,-16,0,-1508,12,-160,-2,-13752,-56,-19449,-78,-26812,144,-15421,83,-31938,34,-93065,101,
    -2749,-1,-31939,-6,-288,0,-866,0,-104,0,-92,0,-93,0,-136,-1,-135,0,-398,-2,-888,10,
    -152,2,-147,2,-41,0,-38,0,-1291,12,-77,38,-43,2,-47,4,-81,6,-27,2,-17,1,
    -201,14,-273,21,-332,-3,-94,0,-109,0,-47,-1,-27,0,-117,-1,-49,0,-21,-1,-64,0,
    -22,0,-330,-2,-992,-7,-331,-1,-113,-1,-338,-2,-114,0,-533,-4,-1602,-10,-534,-2,-3650,-21,
    -10951,-63,-3651,-20,-3081,-18,-9245,-54,-3082,-17,-92,-9,-276,-25,-93,-8,-71,0,-115,-1,-558,-4,
    -187,0,-2945,-14,-8836,-43,-2946,-13,-111,-1,-333,-2,-112,0,-104,-1,-312,-2,-105,0,-3051,-15,
    -9155,-44,-3052,-14,-64,-3,-194,-8,-65,-2,-21,0,-166,-1,-561,-3,-188,0,-2897,-9,-8694,-25,
    -147,0,-2751,-46,-109,-3,-329,-7,-110,-2,-83,1,-76,1,-10,1,-96,2,-372,6,-160,3,
    -1439,25,-4317,76,-1439,26,-106,0,-27852,-99,-83875,-298,-1879,-6,-25014,172,-1065,7,-108,-1,-280,0,
    -44,-1,-33,0,-76,0,-76,0,-59,0,-18,0,-388,-2,-136,0,-583,-1,-6474,-14,-21174,-43,
    -7058,-14,-13773,-28,-3374,-6,-37945,-77,-7326,-14,-6077,-71,-370,-4,-52,0,53,-2345,6,-306,7,-366,
    -7,-646,3,-147,2,-116,3,-109,3,-125,0,-88,-1,-146,1,-60,2,-179,0,-59,169,-11365,
    -15,-338,-3,-62,1,-29,1,-39,427,-18330,248,-10650,4,-76,242,-10479,153,-7478,270,-10741,1,-53,
    5,-166,153,-23561,-1,-2795,0,-84,8,-2250,1,-233,11,-2853,1,-277,8,-2218,1,-151,4,-929,
    2,-739,42,-11134,2,-335,10,-2817,9,-2408,1,-241,35,-9572,4,-928,35,-9567,2,-494,21,-5667,
    95,-3638,14,-525,65,-2469,5,-158,3,-118,5,-71,8,-197,7,-110,12,-225,37,-690,159,-3501,
    1011,-26374,8,-230,23,-589,7,-188,14,-328,10,-310,1256,-32951,122,-3018,1620,-42236,2320,-60655,1,-1794,
    5,-187,-4,-953,-412,-5596,3,-1667,1,-229,1,-685,0,-228,7,-2141,26,-8560,36765,-142,345,0,
    370,-2,73,0,26132,-186,6651,-47,21272,16,4840,-106,26700,-101,66807,-112,2939,-5,0,-48,0,-72,
    0,-214,0,-71,2,-1163,1,-1743,2,-1745,1,-1162,4,-3135,3,-4009,6,-5396,3,-3134,25688,37,
    22415,34,48115,72,6531,-6,25517,-20,85,4,85,5,84,12,64,-1,17,-4,424,20,147,8,
    4415,-8,10710,-18,2533,-9,4320,-8,94,-5,56,-1,30,0,255,0,85,0,1317,-6,3950,-16,
    1316,-5,4398,-18,9134,-37,4057,-17,4397,-18,6887,-17,20658,-48,6886,-16,1940,-5,5817,-13,1865,-3,
    74,0,30,0,42,0,45,0,28,1,47,0,141,0,46,1,26,0,721,2,2142,9,
    714,4,15,0,19,0,45,0,15,1,82,1,129,0,121,1,166,0,800,0,9022,84,
    65,0,65,2,196,2,317,6,121,-3,172,-4,742,-2,187,-3,713,-8,2886,6,20,0,
    2116,56,2114,57,181,2,183,0,359,1,341,0,6721,-19,15029,-44,1344,36,11,0,149,1,
    89,0,99,2,3123,23,10378,78,3452,-21,2943,48,8808,1,2935,1,84,0,100,0,71,0,
    73,0,90,1,284,-9,850,-7,283,12,593,-16,2324,-17,598,-4,3579,13,4573,1,2842,1,
    74,1,1398,-17,4193,-49,1298,-14,38,0,666,-5,1045,28,1000,19,1005,11,1248,15,1778,20,
    1197,-3,535,59,467,50,80,2,53,3,51,4,110,-1,879,0,298,1,385,-2,56,-2,
    56,-3,264,-11,151,-7,451,-19,150,-6,82,-4,123,-5,615,-26,204,-8,792,3,2305,7,
    2756,9,1463,5,5063,15,10,1,2274,8,822,3,1249,4,3747,12,1248,5,774,2,2320,8,
    773,3,107,0,321,2,106,1,177,0,529,0,176,1,89,0,266,0,88,1,115,0,
    259,2,86,0,114,0,47,0,109,0,30,0,46,0,14,0,41,0,13,0,31,-2,
    60,-1,33,-2,31,0,67,-2,197,-3,66,-1,36,-1,108,-3,35,0,7880,-185,327,1,
    199,1,2723,-77,157,-3,155,-5,3389,-116,223,-1,83,0,-3,136,-1,23,0,14,-91,3563,
    -5,3049,-3,681,-1,333,-9,476,-4,209,-26,1428,-33,1812,-6,305,-33,1771,83,2,107,3,
    121,3,82,2,3206,78,5213,127,4405,105,2806,68,353,8,47,2,26,1,38,0,34,1,
    110,3,48,0,63,2,3106,62,9319,188,3105,63,87,2,260,6,86,3,57,1,85,2,
    86,2,56,2,408,11,1224,36,79,3,328,12,2281,86,6840,260,2280,88,123,4,370,14,
    122,5,276,10,828,31,68,3,47,1,161,4,48,1,76,1,43,0,62,1,66,1,
    42,1,2865,51,5504,98,3008,54,839,16,761,14,1345,24,701,39,720,41,520,9,87,1,
    99,1,62,1,156,7,74,-2,99,-1,91,2,852,21,833,18,838,9,1414,16,558,6,
    371,13,149,6,508,0,850,3,302,-10,3284,-75,2334,43,2356,51,590,61,227,29,209,15,
    344,0,543,-33,387,-22,561,11,1665,49,162,7,2878,101,1061,94,209,33,415,43,1116,48,
    494,72,756,24,356,13,430,14,153,5,207,6,251,8,152,6,731,21,1243,39,948,31,
    729,23,3607,136,3411,52,172,7
  ]);

  // ---------- helpers (deterministic; no invention) ----------
  // NOTE: Number(null) === 0 and Number("") === 0, which would turn a missing coordinate into a
  // real point at 0,0. Treat null/undefined/blank as absent so eligibility reports it honestly.
  function num(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function txt(v) { return v == null ? "" : String(v).trim(); }
  function isoDate(v) { var s = txt(v); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null; }
  // Compass directions and unit markers stay uppercase — "401 SW 1 Ave", never "401 Sw 1 Ave".
  var KEEP_UPPER = { N: 1, S: 1, E: 1, W: 1, NE: 1, NW: 1, SE: 1, SW: 1, US: 1, SR: 1, LLC: 1, LP: 1, LLP: 1, INC: 1, PA: 1, NA: 1, II: 1, III: 1, IV: 1 };
  function titleish(s) {
    return txt(s).toLowerCase().replace(/\s+/g, " ")
      .replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); })
      .replace(/\b[A-Za-z]{1,3}\b/g, function (w) {
        return KEEP_UPPER[w.toUpperCase()] ? w.toUpperCase() : w;
      });
  }
  function money(n) {
    var v = num(n);
    if (v == null || v <= 0) return null;
    if (v >= 1000000) return "$" + (v / 1000000).toFixed(v >= 10000000 ? 0 : 1).replace(/\.0$/, "") + " million";
    if (v >= 1000) return "$" + Math.round(v / 1000) + ",000";
    return "$" + v.toLocaleString();
  }
  function inBroward(lat, lon) {
    lat=num(lat); lon=num(lon);
    if (lat==null || lon==null || lat<BROWARD_BOX.minLat || lat>BROWARD_BOX.maxLat ||
        lon<BROWARD_BOX.minLon || lon>BROWARD_BOX.maxLon) return false;
    var x=lon*1e6, y=lat*1e6, edges=countyEdges[Math.floor(y/10000)] || [], inside=false;
    for (var i=0; i<edges.length; i++) {
      var e=edges[i];
      if ((e[1]>y)!==(e[3]>y) && x < e[0]+(e[2]-e[0])*(y-e[1])/(e[3]-e[1])) inside=!inside;
    }
    return inside;
  }
  function faaCity(city) {
    var name=titleish(city);
    if (/^Pompano$/i.test(name)) return 'Pompano Beach';
    if (/^Ft\.? Lauderdale$/i.test(name)) return 'Fort Lauderdale';
    if (/^City of Hollywood, Florida$/i.test(name)) return 'Hollywood';
    return name || null;
  }
  // Limit the public sponsor line to reviewed organization names.
  var publicSponsors = new Set([
    "1055 N Federal LLC",
    "201 N FEDERAL HIGHWAY LLC",
    "American Towers LLC - WB",
    "Beach Causeway, LLC",
    "Beauchamp Construction Co., Inc.",
    "CYPRESS DEVELOPMENT LLC",
    "Centerline Communications, LLC",
    "Coastal Construction - MA",
    "Crown Castle (DK)",
    "Crown Castle USA (CB)",
    "FIRST DANIA BEACH.LLC",
    "FLORIDA POWER & LIGHT",
    "FLORIDA POWER AND LIGHT COMPANY",
    "Las Olas Riverfront, LP",
    "THOMPSON ENGINEERING & CONSULTING, INC."
]);
  function publicFaaSponsor(raw) {
    var name=txt(raw);
    return publicSponsors.has(name)?name:null;
  }
  function fmtDate(iso) {
    if (!iso) return null;
    var p = String(iso).slice(0, 10).split("-");
    if (p.length !== 3) return null;
    var months = ["Jan.", "Feb.", "March", "April", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];
    return months[Number(p[1]) - 1] + " " + Number(p[2]) + ", " + p[0];
  }

  var STORM_RE = /(roof|shutter|window|impact|generator|seawall|sea wall|drainage|storm|hurricane|flood|elevat)/i;
  var DEMO_RE = /\b(demo|demolition|demolish)\b/i;

  // ---------- SignalV1 factory ----------
  function makeSignal(base) {
    var conflicts = base.conflicts || [];
    var status = base.verification_status || STATUS.PRELIMINARY;
    if (conflicts.length) status = STATUS.CONFLICT;
    return {
      // IDENTITY
      signal_id: base.signal_id,
      signal_version: SIGNAL_VERSION,
      source_name: base.source_name,
      source_record_id: base.source_record_id,
      source_record_url: base.source_record_url || null,
      source_table: base.source_table,
      source_record_date: base.source_record_date || null,
      first_detected_at: base.first_detected_at || null,
      last_seen_at: base.last_seen_at || null,
      // CLASSIFICATION
      signal_type: base.signal_type,
      signal_subtype: base.signal_subtype || null,
      category: base.category,
      public_label: base.public_label,
      verification_status: status,
      confidence: base.confidence == null ? 0.5 : base.confidence,
      editorial_priority: base.editorial_priority == null ? 0 : base.editorial_priority,
      public_eligibility: false,      // set by applyEligibility()
      review_status: REVIEW.NEW,
      // LOCATION
      latitude: base.latitude,
      longitude: base.longitude,
      address: base.address || null,
      municipality: base.municipality || null,
      neighborhood: base.neighborhood || null,
      verified_parcel_id: base.verified_parcel_id || null,
      geographic_precision: base.geographic_precision || "unknown",
      location_source: base.location_source || null,
      // PROJECT CONTEXT
      project_name: base.project_name || null,
      owner_or_applicant: base.owner_or_applicant || null,
      contractor_or_sponsor: base.contractor_or_sponsor || null,
      valuation_or_amount: base.valuation_or_amount == null ? null : base.valuation_or_amount,
      project_scale: base.project_scale || null,
      related_record_count: base.related_record_count == null ? 0 : base.related_record_count,
      related_signal_ids: base.related_signal_ids || [],
      related_source_records: base.related_source_records || [],
      // EDITORIAL CONTENT (filled by intelligence pass)
      headline: base.headline || null,
      summary: base.summary || null,
      what_happened: base.what_happened || null,
      why_it_matters: base.why_it_matters || null,
      what_changed: base.what_changed || null,
      what_to_watch: base.what_to_watch || null,
      caveat: base.caveat || null,
      what_it_does_not_prove: base.what_it_does_not_prove || null,
      evidence_summary: base.evidence_summary || null,
      source_attribution: base.source_attribution || null,
      // STATE
      conflicts: conflicts,
      exclusion_reasons: [],
      layer: base.layer
    };
  }

  // ---------- PERMIT ADAPTER ----------
  // Only meaningful activity becomes a Signal: $500k+, demolition, storm-related work.
  // Routine minor permits are intentionally excluded (documented in exclusion_reasons).
  function fromPermit(r) {
    var lat = num(r.lat), lon = num(r.lon);
    // Only the permit's own valuation may drive a public "declared value"
    // claim. valuation_usd_clean can include downstream property context.
    var value = num(r.valuation);
    var text = [r.permit_type, r.description, r.work_type].join(" ");
    var isDemo = DEMO_RE.test(text);
    var isStorm = STORM_RE.test(text);
    var isHighValue = value != null && value >= 500000;

    var layer = LAYER.DEVELOPMENT, subtype = "application";
    if (isDemo) { layer = LAYER.DEMOLITION; subtype = "demolition"; }
    else if (isStorm) { layer = LAYER.STORM; subtype = "storm-related"; }
    else if (isHighValue) { layer = LAYER.HIGH_VALUE; subtype = "high-value"; }

    var meaningful = isDemo || isStorm || isHighValue;
    var recordDate = isoDate(r.applied_date);

    var s = makeSignal({
      signal_id: "permit:" + txt(r.permit_number),
      source_name: "City of Fort Lauderdale permits (Accela)",
      source_record_id: txt(r.permit_number),
      source_table: "permits",
      source_record_date: recordDate,
      first_detected_at: isoDate(r.last_seen_at) || recordDate,
      last_seen_at: isoDate(r.last_seen_at),
      signal_type: "development",
      signal_subtype: subtype,
      category: "Permit application",
      public_label: LAYER_LABEL[layer],
      verification_status: STATUS.VERIFIED,   // official municipal record
      confidence: lat != null && lon != null ? 0.9 : 0.4,
      editorial_priority: isHighValue ? (value >= 2000000 ? 90 : 70) : (isDemo ? 60 : (isStorm ? 50 : 20)),
      latitude: lat, longitude: lon,
      address: titleish(r.address) || null,
      municipality: "Fort Lauderdale",
      neighborhood: r.region || null,
      geographic_precision: lat != null && lon != null ? "point" : "none",
      location_source: "permit geocode",
      owner_or_applicant: titleish(r.owner_name || r.applicant_name) || null,
      contractor_or_sponsor: titleish(r.contractor_name) || null,
      valuation_or_amount: value,
      project_scale: isHighValue ? "major" : "standard",
      layer: layer,
      source_attribution: "City of Fort Lauderdale public permit record " + txt(r.permit_number)
    });
    if (!meaningful) s.exclusion_reasons.push("routine permit: below $500k, not demolition, not storm-related");
    s._meaningful = meaningful;
    s._raw = r;
    return s;
  }

  // ---------- FAA ADAPTER (Broward only) ----------
  function fromFaa(r) {
    var lat = num(r.lat), lon = num(r.lon);
    var st = txt(r.structure_type);
    var isCrane = /^CRANE/i.test(st);
    var height = num(r.agl_height);
    var recordDate = isoDate(r.date_entered);

    var s = makeSignal({
      signal_id: "faa:" + txt(r.asn),
      source_name: "FAA Obstruction Evaluation (OE/AAA)",
      source_record_id: txt(r.asn),
      source_record_url: r.asn ? "https://oeaaa.faa.gov/oeaaa/external/searchAction.jsp?action=displayOECase&oeCaseID=" + encodeURIComponent(txt(r.asn)) : null,
      source_table: "faa_oeaaa",
      source_record_date: recordDate,
      first_detected_at: isoDate(r.first_fetched_at) || recordDate,
      last_seen_at: isoDate(r.last_fetched_at),
      signal_type: "aviation-obstruction",
      signal_subtype: isCrane ? "crane" : "tall-structure",
      category: "FAA obstruction case",
      public_label: LAYER_LABEL[LAYER.FAA],
      verification_status: STATUS.VERIFIED,   // federal case record
      confidence: lat != null && lon != null ? 0.85 : 0.3,
      editorial_priority: isCrane ? 80 : (height != null && height >= 200 ? 70 : 40),
      latitude: lat, longitude: lon,
      address: null,
      municipality: faaCity(r.nearest_city),
      geographic_precision: lat != null && lon != null ? "point" : "none",
      location_source: "FAA filed coordinates",
      project_name: titleish(r.structure_description) || null,
      owner_or_applicant: titleish(r.sponsor) || null,
      contractor_or_sponsor: publicFaaSponsor(r.sponsor),
      valuation_or_amount: null,
      project_scale: height != null ? height + " ft AGL proposed" : null,
      layer: LAYER.FAA,
      source_attribution: "FAA OE/AAA case " + txt(r.asn)
    });
    s._meaningful = true;
    s._height = height;
    s._status_code = txt(r.status_code);
    s._structure_type = st;
    s._raw = r;
    if (!inBroward(lat, lon)) s.exclusion_reasons.push("outside Broward County bounds");
    return s;
  }

  // ---------- FDEP ADAPTER ----------
  function fromFdep(r) {
    var lat = num(r.lat), lon = num(r.lon);
    var permitType = txt(r.permit_type);
    var status = txt(r.permit_status);
    var recordDate = isoDate(r.received_date);
    var action = txt(r.agency_action);

    var s = makeSignal({
      signal_id: "fdep:" + txt(r.permit_id || r.objectid),
      source_name: "Florida DEP Environmental Resource Permits",
      source_record_id: txt(r.permit_id || r.objectid),
      source_record_url: txt(r.documents_url) || null,
      source_table: "fdep_erp",
      source_record_date: recordDate,
      first_detected_at: isoDate(r.first_fetched_at) || recordDate,
      last_seen_at: isoDate(r.last_fetched_at),
      signal_type: "environmental",
      signal_subtype: action ? "agency-action" : "application",
      category: "Environmental resource permit",
      public_label: LAYER_LABEL[LAYER.ENVIRONMENTAL],
      verification_status: STATUS.VERIFIED,   // state agency record
      confidence: lat != null && lon != null ? 0.85 : 0.3,
      editorial_priority: /issued/i.test(status) ? 55 : 45,
      latitude: lat, longitude: lon,
      address: titleish(r.street_address) || null,
      municipality: titleish(r.city) || null,
      geographic_precision: lat != null && lon != null ? "point" : "none",
      location_source: "FDEP filed coordinates",
      project_name: titleish(r.project_name) || null,
      owner_or_applicant: titleish(r.applicant_company || r.applicant_name) || null,
      valuation_or_amount: null,
      project_scale: null,
      layer: LAYER.ENVIRONMENTAL,
      source_attribution: "FDEP ERP record " + txt(r.permit_id || r.objectid)
    });
    s._meaningful = true;
    s._permit_type = permitType;
    s._status = status;
    s._action = action;
    s._raw = r;
    if (!inBroward(lat, lon)) s.exclusion_reasons.push("outside Broward County bounds");
    return s;
  }

  // ---------- CLERK ADAPTER (deferred interface — never manufactures coordinates) ----------
  // Preliminary Clerk records currently carry no coordinates and no verified parcel link.
  // This interface accepts an OPTIONAL resolver that must return a verified {lat, lon, parcel_id,
  // location_source}. Without a resolver result the Signal is produced but explicitly excluded
  // from the map. No geocoding of names or legal descriptions. No text-similarity parcel guessing.
  var CLERK_TYPES = { D: "deed", M: "mortgage", NOC: "notice of commencement", LIE: "lien", LP: "lis pendens", FJ: "judgment" };
  function fromClerk(r, resolveLocation) {
    var loc = typeof resolveLocation === "function" ? resolveLocation(r) : null;
    var isVerifiedLoc = !!(loc && num(loc.lat) != null && num(loc.lon) != null && loc.parcel_id);
    var docCode = txt(r.doc_type || r.doc_type_code).toUpperCase();
    var recordDate = isoDate(r.record_date || r.recording_date_iso);
    var preliminary = txt(r.source) === "acclaimweb-public-search" || txt(r.verification_status) === "preliminary";

    var s = makeSignal({
      signal_id: "clerk:" + txt(r.instrument_number),
      source_name: preliminary ? "Broward Clerk (preliminary public search)" : "Broward Clerk official records",
      source_record_id: txt(r.instrument_number),
      source_table: preliminary ? "broward_clerk_preliminary" : "broward_clerk_records_doc",
      source_record_date: recordDate,
      first_detected_at: isoDate(r.preliminary_first_seen_at) || recordDate,
      signal_type: "property-record",
      signal_subtype: CLERK_TYPES[docCode] || (txt(r.doc_type) || "recording").toLowerCase(),
      category: "Recorded instrument",
      public_label: "Property record",
      verification_status: preliminary ? STATUS.PRELIMINARY : STATUS.VERIFIED,
      confidence: isVerifiedLoc ? 0.7 : 0.2,
      editorial_priority: docCode === "NOC" ? 65 : 35,
      latitude: isVerifiedLoc ? num(loc.lat) : null,
      longitude: isVerifiedLoc ? num(loc.lon) : null,
      verified_parcel_id: isVerifiedLoc ? loc.parcel_id : null,
      geographic_precision: isVerifiedLoc ? "parcel" : "none",
      location_source: isVerifiedLoc ? loc.location_source || "verified parcel link" : null,
      owner_or_applicant: titleish(r.first_direct_name) || null,
      layer: LAYER.DEVELOPMENT,
      source_attribution: "Broward Clerk instrument " + txt(r.instrument_number)
    });
    s._meaningful = docCode === "NOC" || docCode === "LIE" || docCode === "LP";
    s._raw = r;
    if (!isVerifiedLoc) s.exclusion_reasons.push("no verified parcel or coordinate link — Clerk mapping deferred by policy");
    return s;
  }

  // ---------- PROPERTY TRANSFER ADAPTER (deeds + easements) ----------
  // Input rows come from the read-only view broward_property_transfer_links, which links a Clerk
  // instrument to an official county parcel by EXACT canonical folio and nothing else.
  //
  // Scope is deliberately narrow. Mortgages, liens, lis pendens and judgments are NOT handled here:
  // the Clerk's public files carry no parcel identifier for those instrument types, and the Clerk's
  // own instrument-link file does not reach a parcel-bearing instrument for them (audited 2026-07-19).
  // An instrument-to-instrument link is not evidence of shared property.
  var TRANSFER_TYPE = {
    PROPERTY_TRANSFER: "PROPERTY_TRANSFER",
    OWNERSHIP_CHANGE: "OWNERSHIP_CHANGE",
    EASEMENT_RECORDED: "EASEMENT_RECORDED"
  };

  // Deed subtypes that state a conveyance of title on their face. The Clerk's doc file uses the
  // generic code "D" and does not publish the subtype, so this stays empty in practice and the
  // adapter falls back to PROPERTY_TRANSFER rather than asserting that ownership changed.
  var OWNERSHIP_SUBTYPES = { WD: 1, "WD*": 1, SWD: 1, GWD: 1, TRD: 1 };

  function fromPropertyTransfer(r) {
    var isEasement = txt(r.doc_type_code).toUpperCase() === "EAS" || txt(r.instrument_kind) === "easement";
    var lat = num(r.latitude), lon = num(r.longitude);
    var amount = num(r.consideration_amount);
    var recordDate = isoDate(r.recording_date);
    var subtype = txt(r.deed_subtype).toUpperCase();
    var instrument = txt(r.instrument_number);
    var official = txt(r.record_source) !== "preliminary";

    var signalType = isEasement ? TRANSFER_TYPE.EASEMENT_RECORDED
      : (OWNERSHIP_SUBTYPES[subtype] ? TRANSFER_TYPE.OWNERSHIP_CHANGE : TRANSFER_TYPE.PROPERTY_TRANSFER);

    var s = makeSignal({
      signal_id: "transfer:" + instrument + ":" + txt(r.folio_canonical),
      source_name: official ? "Broward Clerk official records" : "Broward Clerk (preliminary public search)",
      source_record_id: instrument,
      source_table: "broward_property_transfer_links",
      source_record_date: recordDate,
      signal_type: signalType,
      signal_subtype: isEasement ? "easement" : "deed",
      category: isEasement ? "Recorded easement" : "Recorded deed",
      public_label: LAYER_LABEL[isEasement ? LAYER.EASEMENT : LAYER.DEED],
      verification_status: official ? STATUS.VERIFIED : STATUS.PRELIMINARY,
      confidence: lat != null && lon != null ? 0.9 : 0.2,
      editorial_priority: isEasement ? 40 : (amount != null && amount >= 5000000 ? 90 : (amount != null && amount >= 1000000 ? 70 : 45)),
      latitude: lat, longitude: lon,
      address: titleish(r.address) || null,
      municipality: null,               // the county layer publishes no municipality value; see caveat
      verified_parcel_id: txt(r.folio_canonical) || null,
      geographic_precision: lat != null && lon != null ? "parcel" : "none",
      location_source: "official county parcel centroid, matched by exact canonical folio",
      owner_or_applicant: titleish(r.parties) || null,
      valuation_or_amount: amount,
      layer: isEasement ? LAYER.EASEMENT : LAYER.DEED,
      source_attribution: "Broward Clerk instrument " + instrument + " · county parcel " + txt(r.folio_canonical)
    });

    // A record the linkage view could not resolve to exactly one parcel never reaches the map.
    var state = txt(r.verification_state).toUpperCase();
    if (state === "CONFLICT") {
      s.verification_status = STATUS.CONFLICT;
      s.conflicts = [{ field: "parcel", values: [r.folio_canonical], sources: ["clerk lgl-ver", "county parcel layer"] }];
      s.exclusion_reasons.push("instrument references more than one parcel; a single point would misstate it");
    } else if (state === "UNRESOLVED") {
      s.exclusion_reasons.push("clerk folio is not present in the official county parcel layer");
    }

    s._meaningful = true;
    s._is_easement = isEasement;
    s._raw = r;
    return s;
  }

  // ---------- PHASE 8: PUBLIC-ELIGIBILITY RULESET ----------
  function applyEligibility(s) {
    var reasons = s.exclusion_reasons;
    if (s.latitude == null || s.longitude == null) reasons.push("no reliable location");
    else if (!inBroward(s.latitude, s.longitude)) reasons.push("location outside Broward bounds");
    if (!s.source_name || !s.source_record_id) reasons.push("missing source identification");
    if (!s.source_record_date) reasons.push("missing source record date");
    if (s.verification_status === STATUS.CONFLICT) reasons.push("unresolved source conflict");
    if (s.verification_status === STATUS.NEEDS_REVIEW) reasons.push("needs review before public display");
    if (s._meaningful === false) { /* already recorded a routine-permit reason */ }
    s.public_eligibility = reasons.length === 0 && s._meaningful !== false;
    return s;
  }

  // ---------- PHASE 9: INTELLIGENCE PASS (deterministic facts, prose as presentation) ----------
  function applyIntelligence(s) {
    var where = s.address || s.neighborhood || s.municipality || "Broward County";
    var dateStr = fmtDate(s.source_record_date);
    var amt = money(s.valuation_or_amount);

    if (s.source_table === "permits") {
      var kind = s.signal_subtype;
      if (kind === "demolition") {
        s.headline = "Demolition permit filed at " + where;
        s.what_happened = "A demolition permit application was filed.";
        s.why_it_matters = "Demolition filings often precede redevelopment of a parcel.";
        s.what_to_watch = "Watch for a follow-on construction application at the same address.";
      } else if (kind === "storm-related") {
        s.headline = "Storm-related work filed at " + where;
        s.why_it_matters = "The filing describes hardening or repair-type work (roofing, openings, drainage, seawall or generator).";
        s.what_to_watch = "Watch whether similar filings cluster on nearby blocks.";
      } else if (kind === "high-value") {
        s.headline = (amt ? amt + " " : "High-value ") + "permit application filed at " + where;
        s.why_it_matters = "Declared value of " + (amt || "$500,000 or more") + " signals a substantial project on this parcel.";
        s.what_to_watch = "Watch for issuance, contractor changes and related sub-permits.";
      } else {
        s.headline = "Permit application filed at " + where;
        s.why_it_matters = "Routine filing; retained for context.";
        s.what_to_watch = null;
      }
      s.caveat = "This is a permit APPLICATION on the public record. It does not prove work has started, been approved, or been completed. Declared values are applicant-supplied.";
      s.evidence_summary = "Permit " + s.source_record_id + (dateStr ? " · applied " + dateStr : "") + (amt ? " · declared " + amt : "");
    } else if (s.source_table === "faa_oeaaa") {
      var isCrane = s.signal_subtype === "crane";
      var ht = s._height != null ? s._height + " ft above ground level" : null;
      s.headline = isCrane
        ? "Crane proposal enters FAA review near " + (s.municipality || "Broward")
        : "Tall-structure filing appears near " + (s.municipality || "Broward");
      s.why_it_matters = isCrane
        ? "Crane cases are filed before tall equipment goes up, so they can surface large projects earlier than local permits."
        : "Tall-structure cases indicate a proposed height that requires federal airspace review.";
      s.what_changed = s._status_code ? "FAA case status: " + s._status_code + "." : null;
      s.what_to_watch = "Watch for a determination and for matching local permit activity at the same location.";
      s.caveat = "An FAA case is an airspace filing under federal review. It does NOT mean construction has started or been approved locally.";
      s.evidence_summary = "FAA case " + s.source_record_id + (dateStr ? " · entered " + dateStr : "") + (ht ? " · " + ht : "");
    } else if (s.source_table === "fdep_erp") {
      var act = s._action;
      s.headline = act
        ? "State agency action recorded for " + (s.project_name || "Broward project")
        : "Environmental permit application filed" + (s.municipality ? " in " + s.municipality : "");
      s.why_it_matters = "Environmental resource permits cover work such as docks, seawalls, stormwater and wetland impacts, and are often filed ahead of visible construction.";
      s.what_changed = act ? "Agency action: " + act + "." : null;
      s.what_to_watch = "Watch for a status change and for related local permits at the same site.";
      s.caveat = "This is a state environmental permit record. It does not establish environmental impact, approval, or that work has begun. Source permit type: " + (s._permit_type || "not stated") + ".";
      s.evidence_summary = "FDEP " + s.source_record_id + (dateStr ? " · received " + dateStr : "") + (s._status ? " · " + s._status : "");
    } else if (s.source_table === "broward_property_transfer_links") {
      // Wording rule: a recording is a recording. State only what the instrument itself establishes.
      if (s._is_easement) {
        s.headline = "Easement recorded affecting " + where;
        s.what_happened = "An easement was recorded affecting this parcel.";
        s.why_it_matters = "An easement is a recorded interest in the parcel held by someone other than the owner.";
        s.what_to_watch = "Watch for permits or utility work on the same parcel.";
        s.caveat = "This is the fact of a recorded easement. It does not establish what the easement permits, who benefits from it, or how it affects use of the property. Read the recorded instrument for its terms.";
      } else {
        s.headline = (amt ? amt + " deed recorded at " : "Deed recorded at ") + where;
        s.what_happened = amt
          ? "A deed with a stated amount of " + amt + " was recorded."
          : "A deed was recorded for this parcel.";
        s.why_it_matters = "Recorded deeds are the public trail of who is buying property, and where.";
        s.what_to_watch = "Watch for permit, demolition or FAA activity on the same parcel after a transfer.";
        s.caveat = "This is a recorded deed on the public record, matched to the county parcel by exact folio. " +
          "The stated amount is what the instrument declares — it is not an appraisal, not a market value, and not proof the sale was arm's length. " +
          "A recorded deed does not prove that ownership changed in the way you might assume, that development is planned, or that any construction will occur.";
      }
      s.what_it_does_not_prove = s.caveat;
      s.evidence_summary = "Clerk instrument " + s.source_record_id +
        (dateStr ? " · recorded " + dateStr : "") +
        (s.verified_parcel_id ? " · parcel " + s.verified_parcel_id : "") +
        (amt ? " · stated " + amt : "");
    } else if (String(s.source_table).indexOf("clerk") > -1) {
      s.headline = titleish(s.signal_subtype) + " recorded";
      s.why_it_matters = "Recorded instruments show ownership, financing and construction-notice activity.";
      s.caveat = s.verification_status === STATUS.PRELIMINARY
        ? "PRELIMINARY: read from the Clerk's public search ahead of the verified county feed. Not yet reconciled to the official record."
        : "Official recorded instrument.";
      s.evidence_summary = "Instrument " + s.source_record_id + (dateStr ? " · recorded " + dateStr : "");
    }

    s.summary = [s.why_it_matters, s.what_changed].filter(Boolean).join(" ");
    s.source_attribution = s.source_attribution || s.source_name;
    return s;
  }

  function build(record, kind, opts) {
    var s;
    if (kind === "permit") s = fromPermit(record);
    else if (kind === "faa") s = fromFaa(record);
    else if (kind === "fdep") s = fromFdep(record);
    else if (kind === "clerk") s = fromClerk(record, opts && opts.resolveLocation);
    else if (kind === "transfer") s = fromPropertyTransfer(record);
    else return null;
    applyEligibility(s);
    applyIntelligence(s);
    return s;
  }

  // ---------- Bounded, viewport-aware retrieval service ----------
  // Complete-data support = every eligible record is DISCOVERABLE through bounded, filterable
  // queries. It never means loading whole tables into the browser. Each request is capped,
  // deterministically ordered, geographically bounded, and cancellable.
  var PERMIT_ELIGIBLE_OR = "(valuation.gte.500000,description.ilike.*demol*,permit_type.ilike.*demol*," +
    "description.ilike.*roof*,permit_type.ilike.*roof*,description.ilike.*seawall*,description.ilike.*shutter*," +
    "description.ilike.*window*,description.ilike.*generator*,description.ilike.*drainage*,description.ilike.*storm*)";

  // County deeds and easements stay off the public site until the Clerk confidentiality
  // review clears them. Nothing here requests those tables. Empty this list to restore them.
  var HELD_SOURCES = ["deeds", "easements"];
  function released(keys) { return keys.filter(function (k) { return HELD_SOURCES.indexOf(k) < 0; }); }
  // The permit filter reads every filing in range, and one long range can pass the
  // service's three-second limit. Read recent months first, then older ones if there is room.
  var PERMIT_WINDOWS = [60, 180, 365];
  function dayBefore(days) { return new Date(Date.now() - days * 86400000).toISOString().slice(0, 10); }

  function createService(cfg) {
    var SB = cfg.supabaseUrl.replace(/\/$/, "") + "/rest/v1/";
    var KEY = cfg.key;
    var PAGE_CAP = cfg.pageCap || 600;      // hard per-request ceiling
    var embedController;
    var seq = 0;                            // stale-response guard

    var SOURCES = {
      permits: {
        table: "permits", latCol: "lat", lonCol: "lon", dateCol: "applied_date", kind: "permit",
        select: "permit_number,address,permit_type,description,valuation,valuation_usd_clean,applied_date,last_seen_at,lat,lon,region,contractor_name,applicant_name,owner_name,work_type",
        order: "applied_date.desc.nullslast", extra: { or: PERMIT_ELIGIBLE_OR }
      },
      faa: {
        table: "faa_oeaaa", latCol: "lat", lonCol: "lon", dateCol: "date_entered", kind: "faa",
        select: "asn,date_entered,structure_type,structure_description,agl_height,status_code,sponsor,nearest_city,lat,lon,in_broward,first_fetched_at,last_fetched_at",
        order: "date_entered.desc.nullslast", extra: { in_broward: "eq.true" }
      },
      fdep: {
        table: "fdep_erp", latCol: "lat", lonCol: "lon", dateCol: "received_date", kind: "fdep",
        select: "permit_id,objectid,project_name,applicant_company,applicant_name,permit_type,permit_status,agency_action,received_date,street_address,city,lat,lon,documents_url,first_fetched_at,last_fetched_at",
        order: "received_date.desc.nullslast", extra: {}
      },
      // Only freshness-gated, map_eligible rows are ever requested. The current view returns zero
      // rows if its materialized snapshot trails the ingested Clerk source by >2 business days.
      deeds: {
        table: "broward_property_transfer_current", latCol: "latitude", lonCol: "longitude",
        dateCol: "recording_date", amountCol: "consideration_amount", cityCol: "situs_city", kind: "transfer",
        select: "instrument_number,doc_type_code,instrument_kind,recording_date,consideration_amount,verified_flag,folio_canonical,source_object_id,latitude,longitude,address,situs_city,property_type,matched_parcel_count,verification_state,linkage_method",
        order: "recording_date.desc.nullslast", extra: { map_eligible: "is.true", doc_type_code: "eq.D" }
      },
      easements: {
        table: "broward_property_transfer_current", latCol: "latitude", lonCol: "longitude",
        dateCol: "recording_date", amountCol: "consideration_amount", cityCol: "situs_city", kind: "transfer",
        select: "instrument_number,doc_type_code,instrument_kind,recording_date,consideration_amount,verified_flag,folio_canonical,source_object_id,latitude,longitude,address,situs_city,property_type,matched_parcel_count,verification_state,linkage_method",
        order: "recording_date.desc.nullslast", extra: { map_eligible: "is.true", doc_type_code: "eq.EAS" }
      }
    };

    function buildParams(src, o) {
      var p = {};
      Object.keys(src.extra).forEach(function (k) { p[k] = src.extra[k]; });
      p[src.latCol] = "not.is.null";
      if (o.bounds) {
        p[src.latCol] = "gte." + o.bounds.south;
        p[src.latCol + ".lte"] = null; // placeholder removed below
      }
      return p;
    }

    // PostgREST needs repeated keys for ranges, so build the query string manually.
    function urlFor(src, o, opts) {
      var u = new URL(SB + src.table);
      var q = u.searchParams;
      Object.keys(src.extra).forEach(function (k) { q.set(k, src.extra[k]); });
      if (o.bounds) {
        q.append(src.latCol, "gte." + o.bounds.south);
        q.append(src.latCol, "lte." + o.bounds.north);
        q.append(src.lonCol, "gte." + o.bounds.west);
        q.append(src.lonCol, "lte." + o.bounds.east);
      } else {
        q.append(src.latCol, "not.is.null");
        q.append(src.lonCol, "not.is.null");
      }
      if (o.startDate) q.append(src.dateCol, "gte." + o.startDate);
      if (o.beforeDate) q.append(src.dateCol, "lt." + o.beforeDate);
      if (o.endDate) q.append(src.dateCol, "lte." + o.endDate);
      if (o.minValuation && src.kind === "permit") q.append("valuation", "gte." + o.minValuation);
      if (o.minAmount && src.amountCol) q.append(src.amountCol, "gte." + o.minAmount);
      if (o.municipality && src.cityCol) q.append(src.cityCol, "eq." + o.municipality);
      if (o.instrument && src.kind === "transfer") q.append("instrument_number", "eq." + o.instrument);
      if (o.folio && src.kind === "transfer") q.append("folio_canonical", "eq." + o.folio);
      if (opts && opts.countOnly) { q.set("select", src.latCol); q.set("limit", "1"); }
      else {
        q.set("select", o.omitCounts && src.kind === "permit" ? src.select.split(",").filter(function(k){ return k!=="owner_name" && k!=="applicant_name" && k!=="valuation_usd_clean"; }).join(",") : src.select);
        // Break ties between same-day records at the page boundary.
        var tie = src.kind==="permit" ? ",permit_number.asc" : src.kind==="fdep" ? ",objectid.asc" : "";
        q.set("order", src.order + (o.omitCounts ? tie : ""));
        q.set("limit", String(Math.min(o.limit || PAGE_CAP, PAGE_CAP)));
        q.set("offset", String(o.offset || 0));
      }
      return u;
    }

    function headers(countMode) {
      var h = { apikey: KEY, Accept: "application/json" };
      if (countMode) h.Prefer = "count=planned";   // exact count times out on permits (57014); planner estimate is instant
      return h;
    }

    function countFor(srcKey, o, signal) {
      var src = SOURCES[srcKey];
      return fetch(urlFor(src, o, { countOnly: true }), { headers: headers(true), signal: signal })
        .then(function (r) {
          var cr = r.headers.get("content-range") || "";
          var total = cr.split("/")[1];
          return total && total !== "*" ? Number(total) : null;
        }).catch(function () { return null; });
    }

    // The embedded reader has no totals panel. Keep just two source reads in flight.
    // On a confirmed statement timeout, repeat the identical bounded GET once,
    // after the first batch settles. Never turn a failed source into an empty result.
    // Several short reads add up to the same newest-first list as one long read.
    async function fetchPermits(o, signal) {
      var limit = Math.min(o.limit || PAGE_CAP, PAGE_CAP), rows = [], before = null, partial = false;
      for (var i = 0; i < PERMIT_WINDOWS.length && rows.length < limit; i++) {
        var from = dayBefore(PERMIT_WINDOWS[i]), last = i === PERMIT_WINDOWS.length - 1;
        if (o.startDate && (o.startDate > from || last)) { from = o.startDate; last = true; }
        var part = Object.assign({}, o, { startDate: from, beforeDate: before, limit: limit - rows.length });
        var got = null;
        for (var attempt = 0; attempt < 3 && !got; attempt++) {
          try { got = await fetchRows("permits", part, signal); }
          catch (error) {
            if (signal && signal.aborted || !error.timedOut || attempt === 2) {
              if (!rows.length) throw error;
              partial = true; break;
            }
            await new Promise(function (done) { setTimeout(done, 400 * (attempt + 1)); });
          }
        }
        if (!got) break;
        rows = rows.concat(got); before = from;
        if (last) break;
      }
      return { kind: "permit", key: "permits", rows: rows, partial: partial };
    }
    async function fetchSource(srcKey, o, signal) {
      if (srcKey === "permits" && !o.offset && !o.countOnly) return fetchPermits(o, signal);
      return { kind: SOURCES[srcKey].kind, key: srcKey, rows: await fetchRows(srcKey, o, signal) };
    }
    async function fetchRows(srcKey, o, signal) {
      var src = SOURCES[srcKey];
      var r = await fetch(urlFor(src, o), { headers: headers(false), signal: signal });
      if (!r.ok) {
        var error = new Error(srcKey + " HTTP " + r.status);
        if (r.status === 500) {
          try { error.timedOut = (await r.json()).code === "57014"; } catch (_) {}
        }
        throw error;
      }
      return r.json();
    }
    async function embedSources(wanted, o, signal, version) {
      var results = [], cursor = 0;
      async function attempt(i) {
        try { results[i] = {status:"fulfilled", value:await fetchSource(wanted[i],o,signal)}; }
        catch (reason) { results[i] = {status:"rejected", reason:reason}; }
      }
      async function drain() {
        while (version === seq && cursor < wanted.length) await attempt(cursor++);
      }
      await Promise.all([drain(),drain()]);
      for (var i=0; version===seq && i<results.length; i++) {
        if (results[i].reason && results[i].reason.timedOut) {
          await new Promise(function (done) { setTimeout(done, 450); });
          if (version===seq) await attempt(i);
        }
      }
      return results;
    }

    return {
      PAGE_CAP: PAGE_CAP,
      // Unbounded eligible totals (server-side counts, no rows transferred).
      SOURCE_KEYS: released(Object.keys(SOURCES)),
      totals: function (o) {
        var opt = o || {};
        var keys = released((o && o.sources && o.sources.length) ? o.sources : Object.keys(SOURCES));
        return Promise.all(keys.map(function (k) { return countFor(k, opt); })).then(function (c) {
          var out = { all: 0 };
          keys.forEach(function (k, i) { out[k] = c[i]; out.all += (c[i] || 0); });
          return out;
        });
      },
      // Viewport/filter load. Returns signals + counts + per-source errors; stale calls resolve stale:true.
      load: function (options) {
        var o = options || {};
        var mySeq = ++seq;
        var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        if (embedController) embedController.abort();
        embedController = o.omitCounts ? controller : null;
        var sig = controller ? controller.signal : undefined;
        var wanted = released(o.sources && o.sources.length ? o.sources : ["permits", "faa", "fdep"]);
        var jobs = o.omitCounts ? embedSources(wanted, o, sig, mySeq) : Promise.allSettled(wanted.map(function (k) { return fetchSource(k, o, sig); }));
        var countJobs = o.omitCounts ? [] : wanted.map(function (k) { return countFor(k, o, sig); });

        return Promise.all([jobs, Promise.allSettled(countJobs)]).then(function (both) {
          if (mySeq !== seq) return { stale: true, signals: [], counts: {}, errors: [] };
          var signals = [], counts = {}, errors = [], seen = {};
          both[0].forEach(function (res, i) {
            var key = wanted[i];
            var filtered = both[1][i] && both[1][i].status === "fulfilled" ? both[1][i].value : null;
            if (res.status !== "fulfilled") {
              // A failed request is an ERROR, never a zero-record claim.
              errors.push({ source: key, message: String(res.reason && res.reason.message || res.reason) });
              counts[key] = { eligible: null, loaded: 0, filteredTotal: filtered, failed: true };
              return;
            }
            if (res.value.partial) errors.push({ source: key, partial: true, message: key + " partial" });
            var loaded = 0, excluded = 0;
            res.value.rows.forEach(function (row) {
              var s = build(row, res.value.kind);
              if (!s || seen[s.signal_id]) return;
              seen[s.signal_id] = 1;
              if (s.public_eligibility) { loaded++; signals.push(s); } else excluded++;
            });
            counts[key] = { loaded: loaded, excluded: excluded, fetched: res.value.rows.length,
                            filteredTotal: filtered, failed: false,
                            hasMore: res.value.rows.length >= Math.min(o.limit || PAGE_CAP, PAGE_CAP) };
          });
          return { stale: false, signals: signals, counts: counts, errors: errors,
                   offset: o.offset || 0, generated_at: new Date().toISOString() };
        });
      }
    };
  }

  global.FloridaSignalV1 = {
    VERSION: SIGNAL_VERSION,
    STATUS: STATUS, REVIEW: REVIEW, LAYER: LAYER,
    LAYER_LABEL: LAYER_LABEL, LAYER_COLOR: LAYER_COLOR,
    SOURCE_FAMILIES: SOURCE_FAMILIES, TRANSFER_TYPE: TRANSFER_TYPE,
    fromPermit: fromPermit, fromFaa: fromFaa, fromFdep: fromFdep, fromClerk: fromClerk,
    fromPropertyTransfer: fromPropertyTransfer,
    applyEligibility: applyEligibility, applyIntelligence: applyIntelligence,
    build: build, createService: createService, HELD_SOURCES: HELD_SOURCES,
    inBroward: inBroward, money: money, fmtDate: fmtDate
  };
})(typeof window !== "undefined" ? window : this);
