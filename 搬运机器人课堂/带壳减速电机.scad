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
kit_gearmotor();