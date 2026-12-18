module kit_gearbox(shaft_len=10, cover_lift=0, input_angle=0) {
  $fn=40;
  role="all";
  lift=max(0,cover_lift);
  span=16.8;
  pins=[[-13,-13],[-13,13],[25,-13],[25,13]];
  function inv(a)=tan(a)*180/PI-a;
  function polar(r,a)=[r*cos(a),r*sin(a)];
  module gear(n) {
    p=0.4*n; b=p*cos(20); root=p-1; tip=p+0.8;
    function pt(i,side)=let(r=max(root,b)+(tip-max(root,b))*i/6,
      a=90/n+inv(20)-inv(acos(b/r))-0.08/p*180/PI) polar(r,side*a);
    linear_extrude(height=6,convexity=8)
      union() {
        circle(r=root,$fn=4*n);
        for(k=[0:n-1]) rotate(k*360/n)
          polygon(concat([polar(root-0.35,-90/n)],[for(i=[0:6]) pt(i,-1)],
            [for(i=[6:-1:0]) pt(i,1)],[polar(root-0.35,90/n)]));
      }
  }
  module shell(z,h,inset=0) {
    translate([0,0,z]) hull() for(p=pins)
      translate(p) cylinder(h=h,r=3-inset);
  }
  module bores() {
    for(x=[0,span]) translate([x,0,-3]) cylinder(r=x==0?2.75:2.2,h=22);
    for(p=pins) translate([p[0],p[1],-1]) cylinder(h=18,r=1.15);
  }
  if(role!="rotor") {
    color("#147989") difference() {
      union() {
        difference(){shell(0,11); shell(2.5,11,2);}
        for(p=pins) translate(p) cylinder(r=2.45,h=11);
        for(x=[0,span]) translate([x,0,-1]) cylinder(r=3.6,h=4.5);
      }
      bores();
    }
    translate([0,0,lift]) {
      color("#2ab3b0") difference() {
        union(){
          shell(11,3);
          for(x=[0,span]) translate([x,0,10]) cylinder(h=6,r=3.6);
        }
        bores();
      }
      color("#52667a") for(p=pins) translate(p) {
        cylinder(r=1,h=14.5); translate([0,0,14]) cylinder(h=1.4,r=1.85,$fn=6);
      }
    }
    
    color("#f4a125") translate([span,0,0]) rotate([0,0,input_angle]) {
      translate([0,0,-12]) cylinder(r=2,h=27);
      translate([0,0,3.75]) gear(14);
    }
  }
  if(role!="stator") color("#d4e2e8") rotate([0,0,-input_angle/2]) {
    translate([0,0,3.75]) rotate([0,0,180/28]) gear(28);
    difference() {
      translate([0,0,-0.5]) cylinder(r=2.5,h=16.5+min(32,max(4,shaft_len)));
      translate([-3,1.9,16]) cube([6,2,34]);
    }
  }
}

module kit_gearmotor(shaft_len=10, cover_lift=0, input_angle=0) {
  $fn=40;
  role=is_undef($sim_part) ? "all" : $sim_part;
  lift=max(0,cover_lift);
  span=16;
  pins=[[-13,-13],[-13,13],[25,-13],[25,13]];
  function inv(a)=tan(a)*180/PI-a;
  function polar(r,a)=[r*cos(a),r*sin(a)];
  module gear(n) {
    p=0.4*n; b=p*cos(20); root=p-1; tip=p+0.8;
    function pt(i,side)=let(r=max(root,b)+(tip-max(root,b))*i/6,
      a=90/n+inv(20)-inv(acos(b/r))-0.08/p*180/PI) polar(r,side*a);
    linear_extrude(height=6,convexity=8)
      union() {
        circle(r=root,$fn=4*n);
        for(k=[0:n-1]) rotate(k*360/n)
          polygon(concat([polar(root-0.35,-90/n)],[for(i=[0:6]) pt(i,-1)],
            [for(i=[6:-1:0]) pt(i,1)],[polar(root-0.35,90/n)]));
      }
  }
  module shell(z,h,inset=0) {
    translate([0,0,z]) hull() for(p=pins)
      translate(p) cylinder(h=h,r=3-inset);
  }
  module bores() {
    for(x=[0,span]) translate([x,0,-3]) cylinder(r=x==0?2.75:2.2,h=22);
    for(p=pins) translate([p[0],p[1],-1]) cylinder(h=18,r=1.15);
  }
  if(role!="rotor") {
    color("#147989") difference() {
      union() {
        difference(){shell(0,11); shell(2.5,11,2);}
        for(p=pins) translate(p) cylinder(r=2.45,h=11);
        for(x=[0,span]) translate([x,0,-1]) cylinder(r=3.6,h=4.5);
      }
      bores();
    }
    translate([0,0,lift]) {
      color("#2ab3b0") difference() {
        union(){
          shell(11,3);
          for(x=[0,span]) translate([x,0,10]) cylinder(h=6,r=3.6);
        }
        bores();
      }
      color("#52667a") for(p=pins) translate(p) {
        cylinder(r=1,h=14.5); translate([0,0,14]) cylinder(h=1.4,r=1.85,$fn=6);
      }
    }
    color("#667989") translate([span,0,-20]) cylinder(h=19,r=9);
    color("#f4a125") translate([span,0,0]) rotate([0,0,input_angle]) {
      translate([0,0,-3]) cylinder(r=2,h=18);
      translate([0,0,3.75]) gear(10);
    }
  }
  if(role!="stator") color("#d4e2e8") rotate([0,0,-input_angle/3]) {
    translate([0,0,3.75]) rotate([0,0,180/30]) gear(30);
    difference() {
      translate([0,0,-0.5]) cylinder(r=2.5,h=16.5+min(32,max(4,shaft_len)));
      translate([-3,1.9,16]) cube([6,2,34]);
    }
  }
}

module kit_bench() {
  color("#264563") translate([0,0,-6]) cube([296,204,10],center=true);
  color("#e0eef4") translate([0,0,-1.5]) cube([290,198,3],center=true);
  color("#cbdde9") translate([-75,-40,0.05]) cube([46,46,0.1],center=true);
  color("#708da8") translate([-97,-40,0.15]) cube([2,46,0.2],center=true);
  color("#708da8") translate([-75,-62,0.15]) cube([46,2,0.2],center=true);
  color("#708da8") translate([-53,-40,0.15]) cube([2,46,0.2],center=true);
  color("#708da8") translate([-75,-18,0.15]) cube([46,2,0.2],center=true);
  color("#cbdde9") translate([-75,40,0.05]) cube([46,46,0.1],center=true);
  color("#708da8") translate([-97,40,0.15]) cube([2,46,0.2],center=true);
  color("#708da8") translate([-75,18,0.15]) cube([46,2,0.2],center=true);
  color("#708da8") translate([-53,40,0.15]) cube([2,46,0.2],center=true);
  color("#708da8") translate([-75,62,0.15]) cube([46,2,0.2],center=true);
  color("#acf1cf") translate([75,-40,0.05]) cube([46,46,0.1],center=true);
  color("#00ab78") translate([53,-40,0.15]) cube([2,46,0.2],center=true);
  color("#00ab78") translate([75,-62,0.15]) cube([46,2,0.2],center=true);
  color("#00ab78") translate([97,-40,0.15]) cube([2,46,0.2],center=true);
  color("#00ab78") translate([75,-18,0.15]) cube([46,2,0.2],center=true);
  color("#acf1cf") translate([75,40,0.05]) cube([46,46,0.1],center=true);
  color("#00ab78") translate([53,40,0.15]) cube([2,46,0.2],center=true);
  color("#00ab78") translate([75,18,0.15]) cube([46,2,0.2],center=true);
  color("#00ab78") translate([97,40,0.15]) cube([2,46,0.2],center=true);
  color("#00ab78") translate([75,62,0.15]) cube([46,2,0.2],center=true);
}

module kit_frame() {
  color("#264563") translate([-121,-84,6]) cube([26,24,12],center=true);
  color("#3c7098") translate([-121,-84,72]) cube([14,14,128],center=true);
  color("#bdd3df") translate([-121,-91,73]) cube([5,1,120],center=true);
  color("#264563") translate([-121,-84,132]) cube([20,20,12],center=true);
  color("#264563") translate([-121,84,6]) cube([26,24,12],center=true);
  color("#3c7098") translate([-121,84,72]) cube([14,14,128],center=true);
  color("#bdd3df") translate([-121,77,73]) cube([5,1,120],center=true);
  color("#264563") translate([-121,84,132]) cube([20,20,12],center=true);
  color("#3c7098") translate([-121,0,145]) cube([16,194,14],center=true);
  color("#bdd3df") translate([-121,0,154]) cube([8,190,5],center=true);
  color("#264563") translate([121,-84,6]) cube([26,24,12],center=true);
  color("#3c7098") translate([121,-84,72]) cube([14,14,128],center=true);
  color("#bdd3df") translate([121,-91,73]) cube([5,1,120],center=true);
  color("#264563") translate([121,-84,132]) cube([20,20,12],center=true);
  color("#264563") translate([121,84,6]) cube([26,24,12],center=true);
  color("#3c7098") translate([121,84,72]) cube([14,14,128],center=true);
  color("#bdd3df") translate([121,77,73]) cube([5,1,120],center=true);
  color("#264563") translate([121,84,132]) cube([20,20,12],center=true);
  color("#3c7098") translate([121,0,145]) cube([16,194,14],center=true);
  color("#bdd3df") translate([121,0,154]) cube([8,190,5],center=true);
}

module kit_bridge() {
  color("#264563") translate([-121,0,161]) cube([24,30,10],center=true);
  color("#264563") translate([121,0,161]) cube([24,30,10],center=true);
  color("#3c7098") translate([0,0,173]) cube([262,15,16],center=true);
  color("#bdd3df") translate([0,-8,173]) cube([252,3,6],center=true);
  color("#f9fcff") translate([0,0,182]) cube([242,6,3],center=true);
}

module kit_slide() {
  color("#264563") translate([0,5,167]) cube([38,13,38],center=true);
  color("#f9fcff") translate([0,16,188]) cube([38,28,9],center=true);
  color("#3c7098") translate([0,0,151]) cube([28,24,7],center=true);
}

module kit_magnet() {
  color("#bdd3df") translate([0,0,74]) cube([9,10,124],center=true);
  color("#264563") translate([0,-5,74]) cube([4,1,112],center=true);
  color("#3c7098") translate([0,0,17]) cylinder(r=8,h=8,center=true,$fn=32);
  color("#ffb32d") translate([0,0,10]) cylinder(r=13,h=10,center=true,$fn=32);
  color("#264563") translate([0,0,2.5]) cylinder(r=14,h=5,center=true,$fn=32);
}

module kit_cube0() {
  color("#fb8125") translate([0,0,-1]) cube([24,24,22],center=true);
  color("#adbfc9") translate([0,0,11]) cube([20,20,2],center=true);
  color("#f9fcff") translate([0,-12,0]) cube([14,0.3,5],center=true);
  color("#fb8125") translate([0,-12.2,0]) cube([8,0.2,2],center=true);
}

module kit_cube1() {
  color("#9862db") translate([0,0,-1]) cube([24,24,22],center=true);
  color("#adbfc9") translate([0,0,11]) cube([20,20,2],center=true);
  color("#f9fcff") translate([0,-12,0]) cube([14,0.3,5],center=true);
  color("#9862db") translate([0,-12.2,0]) cube([8,0.2,2],center=true);
}

translate([0,0,0]) rotate([0,0,0]) kit_bench();
translate([0,0,0]) rotate([0,0,0]) kit_frame();
translate([0,-22,0]) rotate([0,0,0]) kit_bridge();
translate([-75,-40,0]) rotate([0,0,0]) kit_slide();
translate([-121,78,176]) rotate([180,0,0]) kit_gearmotor();
translate([111,-22,201]) rotate([180,0,0]) kit_gearmotor();
translate([-75,-62,170]) rotate([-90,0,0]) kit_gearmotor();
translate([-75,-40,84]) rotate([0,0,0]) kit_magnet();
translate([-75,-40,12]) rotate([0,0,0]) kit_cube0();
translate([-75,40,12]) rotate([0,0,0]) kit_cube1();