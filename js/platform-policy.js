"use strict";

const VEEKAY_HELD_CATALOGUE_IDS = new Set([
  "3x5-ft-uv-printer",
  "3x5-ft-uv-flatbed-digital-printer",
  "uv-digital-flatbed-printer-model-1016",
  "docan-h1000",
  "docan-h1000m",
  "docan-h1000rm",
  "docan-h1000m-uv-flatbed-printer",
  "docan-h1000-m-uv-flatbed-printer-8x4-ricohgen-2-heads"
]);

function veekayCatalogueProductIsHeld(id) {
  return VEEKAY_HELD_CATALOGUE_IDS.has(id);
}
