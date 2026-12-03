const CATALOGUE_CATEGORIES = {
  all: "All products",
  uv: "UV printers",
  textile: "Digital textile",
  sublimation: "Dye sublimation",
  solvent: "Solvent & eco-solvent",
  cnc: "CNC & laser",
  labels: "Labels & packaging",
  consumables: "Inks"
};

const VEEKAY_PRODUCTS = (() => {
  const mimaki = "https://mimaki.com/product/inkjet/";
  const official = "https://veekayent.com/";
  const original = "assets/img/original/";
  const items = [
    ["mimaki-ts100-160", "Mimaki TS100-1600", "sublimation", "mimaki-ts100-160.png", "Dye-sublimation transfer printing for apparel, soft signage and home textiles. Ask about local availability or a current equivalent.", { "Print width": "1,610 mm", "Ink type": "Dye sublimation", "Media": "Transfer paper" }, "https://india.mimaki.com/product/inkjet/textile/ts100-1600/specification.html"],
    ["mimaki-jfx200-2513-ex", "Mimaki JFX200-2513 EX", "uv", "mimaki-jfx200-2513ex.png", "Large LED-UV flatbed for printing directly onto rigid media such as acrylic, wood and display boards.", { "Print area": "2,500 × 1,300 mm", "Max. media height": "50 mm", "Curing": "LED UV", "Max. print resolution": "1,200 dpi" }, mimaki + "i-flat/jfx200-2513-ex/specification.html"],
    ["ysr-3224", "YSR 3224", "textile", "YSR-3224.webp", "Reactive belt printer for direct-to-fabric production.", { "Format": "Direct-to-fabric belt", "Ink type": "Reactive textile ink" }, "https://veekayent.com/printers/textile/reactive/ysr-3224-reactive"],
    ["mimaki-jv330-160", "Mimaki JV330-160", "solvent", "mimaki-jv330-series-official.png", "Wide-format eco-solvent printer for vinyl, banners, wraps and signage.", { "Print width": "1,610 mm", "Ink type": "Eco-solvent", "Max. print resolution": "1,200 dpi" }, mimaki + "i-roll/jv330-series/specification.html"],
    ["mimaki-ujv300dtf-75", "Mimaki UJV300DTF-75", "labels", "mimaki-ujv300dtf-75-official.png", "UV direct-to-film printer for transfers applied to objects and product surfaces.", { "Print width": "620 mm", "Media": "UV DTF film", "Ink set": "CMYK, white and clear" }, mimaki + "dtf/ujv300dtf-75/"],
    ["ysr-1816", "YSR 1816 Double-Side Reactive", "textile", "ysr-1816-ad.webp", "Direct reactive textile printing for double-sided fabric applications.", {}, "https://veekayent.com/printers/textile/double-side/double-side-1816"],
    ["vke-2008a-tx", "VKE-2008A TX", "textile", "VKE-2008A TX.webp", "Digital textile production printer in the VKE range.", {}, official],
    ["vke-3208-tx", "VKE-3208 TX", "textile", "VKE-3208 TX.webp", "Digital textile production printer in the VKE range.", {}, official],
    ["v1804e", "V1804E", "textile", "V1804E.webp", "Digital textile machine for fabric production workflows.", {}, official],
    ["v1808e", "V1808E", "textile", "V1808E.webp", "Dye-sublimation printer for industrial textile transfer workflows.", {}, "https://veekayent.com/printers/textile/sublimation/v1808e-sublimation"],
    ["sd3200", "YSR SD3200 Carpet Printer", "textile", "ysr-sdf-carpet.webp", "Digital carpet printing equipment for floor and interior textiles.", {}, "https://veekayent.com/printers/textile/digital-carpet/carpet-sd3200"],
    ["seamless-360", "360° Seamless Rotary Printer", "textile", "seamless-360-rotary.png", "Rotary digital printing equipment for seamless applications.", {}, "https://veekayent.com/printers/textile/seamless-360/seamless-360-textile"],
    ["mimaki-jv200-160", "Mimaki JV200-160", "solvent", "mimaki-jv200-160.png", "Wide-format eco-solvent printer for commercial graphics.", {}, official],
    ["mimaki-swj-320ea", "Mimaki SWJ-320EA", "solvent", "mimaki-swj-320ea.png", "Wide-format solvent printer for large banners and signage.", {}, official],
    ["mimaki-cjv200-160", "Mimaki CJV200-160", "solvent", "mimaki-cjv200-160.png", "Integrated eco-solvent print-and-cut machine for graphics and decals.", {}, official],
    ["mimaki-cjv330-160", "Mimaki CJV330-160", "solvent", "mimaki-cjv330-160.png", "Integrated eco-solvent print-and-cut machine for signage and graphics.", { "Print width": "1,610 mm", "Ink type": "Eco-solvent" }, mimaki + "print-cut/cjv330-series/specification.html"],
    ["mimaki-ucjv300-160", "Mimaki UCJV300-160", "uv", "mimaki-ucjv300-160.png", "Roll-fed UV print-and-cut equipment for graphics and decals.", {}, official],
    ["mimaki-ucjv330-160", "Mimaki UCJV330-160", "uv", "mimaki-ucjv330-160.png", "Roll-fed UV print-and-cut equipment for signage and graphics.", {}, official],
    ["mimaki-jfx200-1213-ex", "Mimaki JFX200-1213 EX", "uv", "mimaki-jfx200-1213ex.png", "LED-UV flatbed for direct printing onto rigid materials.", { "Print area": "1,270 × 1,300 mm" }, official],
    ["mimaki-jfx500-2131", "Mimaki JFX500-2131", "uv", "mimaki-jfx500-2131.png", "Large-format UV flatbed for rigid signage and display boards.", {}, official],
    ["mimaki-jfx600-2513", "Mimaki JFX600-2513", "uv", "mimaki-jfx600-2513.png", "Production UV flatbed for rigid graphics and signage.", {}, official],
    ["mimaki-jfx600-2531", "Mimaki JFX600-2531", "uv", "mimaki-jfx600-2531.png", "Large-format UV flatbed for signage and display production.", {}, official],
    ["mimaki-ts330-1600", "Mimaki TS330-1600", "sublimation", "mimaki-ts330-1600.png", "Dye-sublimation transfer printer for textile production.", {}, official],
    ["mimaki-tiger600-1800ts", "Mimaki Tiger600-1800TS", "sublimation", "mimaki-tiger600-1800ts.png", "Industrial dye-sublimation transfer printer for textile production.", { "Print width": "1,850 mm", "Ink type": "Dye sublimation" }, mimaki + "textile/tiger600-1800ts/specification.html"],
    ["sublimation-ink", "Vee Kay Ultra-HD Sublimation Inks", "consumables", "Sublimation_Ink_by_Veekay_Enteprises_c375aef0.png", "Digital sublimation ink for textile transfer workflows.", { "Type": "Dye sublimation" }, "https://veekayent.com/printers/inks/sublimation-inks/sublimation-inks-vke"],
    ["reactive-ink", "Vee Kay Reactive Textile Ink", "consumables", "Reactive_ink_by_vee_kay_enterprises_c62969ab.png", "Reactive ink for digital textile printing.", { "Type": "Reactive dye ink" }, "https://veekayent.com/printers/inks/reactive-inks/reactive-textile-dyes"],
    ["mimaki-ujv200-160", "Mimaki UJV200-160", "uv", null, "Roll-fed UV-LED printer for signage and display graphics.", {}, "https://veekayent.com/printers/digital-sign/uv-roll-to-roll/sign-mimaki-ujv200-160"],
    ["mimaki-ujv100-160plus", "Mimaki UJV100-160Plus", "uv", null, "Roll-fed UV-LED printer for graphics and layered printing.", {}, "https://veekayent.com/printers/digital-sign/uv-roll-to-roll/sign-mimaki-ujv100-160plus"],
    ["mimaki-ujv55-320", "Mimaki UJV55-320", "uv", null, "Wide-format UV-LED roll printer for large graphics.", {}, "https://veekayent.com/printers/digital-sign/uv-roll-to-roll/sign-mimaki-ujv55-320"],
    ["mimaki-sij-320uv", "Mimaki SIJ-320UV", "uv", null, "Wide-format UV-LED printer for roll media.", {}, "https://veekayent.com/printers/digital-sign/uv-roll-to-roll/sign-mimaki-sij-320uv"],
    ["mimaki-jfx200-2531", "Mimaki JFX200-2531", "uv", null, "UV flatbed printer for rigid panels and signage.", {}, "https://veekayent.com/printers/digital-sign/uv-flatbed/sign-mimaki-jfx200-2531"],
    ["mimaki-uj330h-160", "Mimaki UJ330H-160", "uv", null, "Hybrid UV printer for both rigid and roll media.", {}, "https://veekayent.com/printers/digital-sign/uv-hybrid/sign-mimaki-uj330h-160"],
    ["ysr-1824-reactive", "YSR 1824 High Speed Reactive Printer", "textile", null, "Direct textile printer for reactive ink workflows.", {}, "https://veekayent.com/printers/textile/reactive/ysr-1824-reactive"],
    ["ysr-2232-reactive", "YSR 2232 Wide Bed Reactive System", "textile", null, "Wide-bed direct textile printer for reactive ink workflows.", {}, "https://veekayent.com/printers/textile/reactive/ysr-2232-reactive"],
    ["ysr-2208", "YSR 2208", "textile", null, "Direct textile printer for reactive fabric printing.", {}, "https://veekayent.com/printers/textile/reactive/ysr-2208-reactive"],
    ["ysr-1824-pigment", "YSR 1824 Direct Textile Pigment Printer", "textile", null, "Direct textile printer for pigment ink workflows.", {}, "https://veekayent.com/printers/textile/pigment/pigment-ysr-1824"],
    ["ysr-2232-pigment", "YSR 2232 Wide Direct Pigment Printer", "textile", null, "Wide-format direct textile printer for pigment ink workflows.", {}, "https://veekayent.com/printers/textile/pigment/pigment-ysr-2232"],
    ["ysr-3224-pigment", "YSR 3224 3.2m Pigment Textile Printer", "textile", null, "Pigment version of the YSR 3224 direct textile printer.", {}, "https://veekayent.com/printers/textile/pigment/pigment-ysr-3224"],
    ["wool-sweater-shawl-printer", "Wool Sweater & Shawl Direct Printing Machine", "textile", null, "Direct digital printing equipment for wool sweaters and shawls.", {}, "https://veekayent.com/printers/textile/wool-sweater-shawl/wool-sweater-shawl-printer"],
    ["flatbed-gen6-textile", "Flatbed Digital Printing Machine with Gen 6 Heads", "textile", null, "Flatbed textile printing machine in the Gen 6 range.", {}, "https://veekayent.com/printers/textile/flatbed-gen6/flatbed-gen6-textile"],
    ["mimaki-ujf-3042mkii-e", "Mimaki UJF-3042MkII e", "uv", null, "Small-format UV flatbed for printing on rigid objects.", {}, "https://veekayent.com/printers/mimaki/small-format-uv-flatbed/mimaki-ujf-3042mkii-e"],
    ["mimaki-ujf-6042mkii-e", "Mimaki UJF-6042MkII e", "uv", null, "Small-format UV flatbed for product decoration.", {}, "https://veekayent.com/printers/mimaki/small-format-uv-flatbed/mimaki-ujf-6042mkii-e"],
    ["mimaki-ujf-7151-plus-ii", "Mimaki UJF-7151 Plus II", "uv", null, "UV flatbed for product and industrial component marking.", {}, "https://veekayent.com/printers/mimaki/small-format-uv-flatbed/mimaki-ujf-7151-plus-ii"],
    ["industrial-uv-dtf-printer", "Industrial UV DTF Printing Machine", "labels", null, "Roll-fed UV direct-to-film printing and lamination equipment.", {}, "https://veekayent.com/printers/label-packaging/uv-dtf-pack/uv-dtf-packaging"],
    ["inkjet-label-printer", "Digital Inkjet Roll Label Printer", "labels", null, "Digital roll label printer for variable data and label production.", {}, "https://veekayent.com/printers/label-packaging/inkjet-label/inkjet-label-printer"],
    ["vee-kay-led-uv-curable-inks", "Vee Kay Industrial LED UV Curable Inks", "consumables", null, "UV-curable inks for LED UV printing workflows.", {}, "https://veekayent.com/printers/inks/uv-curable-inks/uv-curable-inks-industrial"],
    ["printhead-flush-maintenance-fluids", "Industrial Printhead Flush & Maintenance Fluids", "consumables", null, "Flushing and maintenance fluids for compatible industrial printheads.", {}, "https://veekayent.com/printers/inks/maintenance-fluids/cleaning-flushing-solutions"]
  ];
  return items.map(([id, name, category, image, blurb, specs, source], index) => ({
    id, name, category, img: image ? original + image : null, blurb, specs, source, featured: index < 5
  }));
})();

const PRODUCT_ALIASES = {
  "Mimaki TS100-160": "mimaki-ts100-160",
  "Konica 512i 8-Head Pro": "imported-konica-512i-8-head-flex-printer",
  "DOCAN H1600M UV Flatbed": "docan-h1600m",
  "DOCAN H3000M Heavy Hybrid": "docan-h3000m",
  "6090 UV Desktop Flatbed": "6090-uv-printer",
  "8-Head i3200 Subli-Master": "v1808e",
  "8-head-sublimation-printer-i3200-print-heads": "v1808e",
  "8 HEAD SUBLIMATION PRINTER (i3200) PRINT HEADS": "v1808e",
  "CNC Router 1325 Heavy Bed": "high-speed-cnc-wood-router"
};
