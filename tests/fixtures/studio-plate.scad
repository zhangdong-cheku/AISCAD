$fn = 56;

/* All dimensions are in millimeters (mm) */
plate_w = 60;   // centered rectangular plate width
plate_d = 40;   // centered rectangular plate depth
plate_h = 5;   // centered rectangular plate thickness
hole_d = 8;    // vertical through-hole diameter

module centered_plate() {
  /* Exact centered boolean cut: cube first, concentric cylinder as direct difference */
  difference() {
    cube([plate_w, plate_d, plate_h], center = true);
    cylinder(h = plate_h + 2, d = hole_d, center = true);
  }
}

/* Render complete 3D entity */
centered_plate();
