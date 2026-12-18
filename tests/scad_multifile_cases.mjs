// Keys in files are relative to the entry script. The native reference must
// see the original file tree so that OpenSCAD resolves each dependency itself.
export const multiFileCases = [
  {
    name: 'nested_bridge',
    source: `include <bridge/frame.scad>
bridge();`,
    files: {
      'bridge/frame.scad': `include <../config/size.scad>
include <./parts/pier.scad>
module bridge() {
  pier();
  translate([span,0,0]) pier();
  translate([0,0,height]) cube([span+4,8,2]);
}`,
      'bridge/parts/pier.scad': 'module pier() cube([4,8,height]);',
      'config/size.scad': 'span=36; height=13;',
    },
    count: 3,
  },
  {
    name: 'same_basename_caps',
    source: `include <left/part.scad>
include <right/part.scad>
end_plate();
translate([25,0,0]) end_plug();`,
    files: {
      'left/part.scad': `include <dims.scad>
module end_plate() difference() {
  cube([plate_w,12,2],center=true);
  cylinder(d=4,h=4,center=true,$fn=16);
}`,
      'left/dims.scad': 'plate_w=18;',
      'right/part.scad': `include <dims.scad>
module end_plug() cylinder(d1=plug_d,d2=plug_d-2,h=6,$fn=12);`,
      'right/dims.scad': 'plug_d=10;',
    },
    count: 2,
  },
  {
    name: 'use_ignores_showroom',
    source: `use <knob.scad>
use <stem.scad>
knob();
translate([0,0,-18]) stem();`,
    files: {
      'knob.scad': `module knob() sphere(r=6,$fn=20);
translate([100,0,0]) knob();`,
      'stem.scad': `module stem() cylinder(h=12,r=2,$fn=10);
cube(80); stem();`,
    },
    count: 2,
  },
  {
    name: 'include_scene_use_tools',
    source: `include <tray/scene.scad>
translate([0,0,8]) cover(tray_w);`,
    files: {
      'tray/scene.scad': `use <../lib/lid.scad>
tray_w=26;
difference() {
  cube([tray_w,16,6]);
  translate([2,2,2]) cube([tray_w-4,12,5]);
}`,
      'lib/lid.scad': `module cover(w) cube([w,16,1.5]);
cover(99);`,
    },
    count: 2,
  },
  {
    name: 'parameterized_spacers',
    source: `include <sizes.scad>
include <standoff.scad>
standoff();
translate([20,0,0]) standoff(bore=5,h=post_h+4);`,
    files: {
      'sizes.scad': 'post_h=8; clearance=3.2;',
      'standoff.scad': `module standoff(h=post_h,bore=clearance) {
  difference() {
    cylinder(h=h,d=10,$fn=6);
    translate([0,0,-1]) cylinder(h=h+2,d=bore,$fn=16);
  }
}`,
    },
    count: 2,
  },
  {
    name: 'private_widths',
    source: `use <rails.scad>
use <stops.scad>
width=21;
rail();
translate([0,8,0]) stop_block();
translate([0,16,0]) cube([width,4,1]);`,
    files: {
      'rails.scad': 'width=36; module rail() cube([width,3,3]);',
      'stops.scad': 'width=7; module stop_block() cube([width,5,8]);',
    },
    count: 3,
  },
  {
    name: 'transitive_pitch_functions',
    source: `use <tooling/jig.scad>
drill_jig(3);
translate([0,18,0]) drill_jig(5);`,
    files: {
      'tooling/jig.scad': `use <math/pattern.scad>
module drill_jig(n) difference() {
  cube([length_for(n),10,4]);
  for (i=[0:n-1])
    translate([hole_at(i),5,-1]) cylinder(d=3,h=6,$fn=12);
}`,
      'tooling/math/pattern.scad': `pitch=8;
function hole_at(i) = pitch*(i+0.5);
function length_for(n) = hole_at(n-1)+pitch/2;`,
    },
    count: 2,
  },
  {
    name: 'commented_directives',
    source: `// use <absent.scad>
/* include <also_absent.scad> */
caption="use <sample.scad>";
include <body.scad> wedge();
use <pin.scad> translate([12,0,0]) pin();`,
    files: {
      'body.scad': `module wedge() linear_extrude(height=9)
  polygon([[0,0],[8,0],[0,5]]);`,
      'pin.scad': 'module pin() cylinder(h=9,d=3,$fn=8);',
    },
    count: 2,
  },
  {
    name: 'looped_rack',
    source: `include <layout.scad>
use <divider.scad>
cube([42,15,2]);
for (x=slots) translate([x,0,2]) divider();`,
    files: {
      'layout.scad': 'slots=[0,10,20,30,40];',
      'divider.scad': `module divider() hull() {
  cube([2,15,1]);
  translate([0,13,10]) cube([2,2,1]);
}`,
    },
    count: 6,
  },
  {
    name: 'child_mounts',
    source: `use <mount.scad>
include <payload.scad>
mount(0) sensor();
mount(27) bracket();`,
    files: {
      'mount.scad': `module mount(x) {
  translate([x,0,4]) rotate([0,0,90]) children();
}`,
      'payload.scad': `module sensor() cube([11,8,3]);
module bracket() linear_extrude(height=6)
  polygon([[0,0],[12,0],[12,2],[2,2],[2,8],[0,8]]);`,
    },
    count: 2,
  },
  {
    name: 'local_router',
    source: `use <panel.scad>
include <handle.scad>
panel(24);
translate([8,8,4]) handle();`,
    files: {
      'panel.scad': `module panel(w) {
  module route(x) {
    translate([x,10,-1]) cylinder(h=6,d=3,$fn=12);
  }
  difference() { cube([w,20,4]); route(4); route(w-4); }
}`,
      'handle.scad': `module handle() difference() {
  cube([8,4,8]);
  translate([2,-1,-1]) cube([4,6,7]);
}`,
    },
    count: 2,
  },
  {
    name: 'guarded_optics',
    source: `as_library=true;
include <lens.scad>
include <cell.scad>
if (mode=="assembly") {
  cell();
  translate([0,0,6]) lens();
} else cube(100);`,
    files: {
      'lens.scad': `module lens() intersection() {
  sphere(r=9,$fn=24);
  cube([20,20,3],center=true);
}
if (is_undef(as_library) || !as_library) lens();`,
      'cell.scad': `mode="assembly";
module cell() difference() {
  cylinder(d=24,h=4,$fn=24);
  translate([0,0,-1]) cylinder(d=15,h=6,$fn=24);
}`,
    },
    count: 2,
  },
];
