"use client";
import { useEffect,useRef,useState,type RefObject } from "react";
import { useExperience } from "@/components/experience-provider";

export default function SolarScene({progress,variant="journey"}:{progress:RefObject<number>;variant?:"hero"|"journey"}){
  const host=useRef<HTMLDivElement>(null),{motion}=useExperience(),[ready,setReady]=useState(false);
  useEffect(()=>{
    const element=host.current;if(!element)return;setReady(false);
    let disposed=false,lost=false,raf=0,visible=false,cleanup=()=>{},resize=()=>{},cancel=()=>{};
    const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;if(visible&&!raf)start();},{rootMargin:"150px"});observer.observe(element);
    let start=()=>{}; // Replaced after the lazy renderer has loaded.
    void Promise.all([import("three"),import("animejs")]).then(([T,A])=>{
      if(disposed)return;let renderer:InstanceType<typeof T.WebGLRenderer>;
      try{renderer=new T.WebGLRenderer({antialias:innerWidth>640,alpha:true,powerPreference:"low-power"});}catch{return;}
      renderer.setPixelRatio(Math.min(devicePixelRatio,innerWidth<640?1.25:1.6));renderer.setClearColor(0x071b14,1);element.appendChild(renderer.domElement);
      const scene=new T.Scene();scene.fog=new T.FogExp2(0x071b14,.025);const camera=new T.PerspectiveCamera(42,1,.1,100);camera.position.set(8,7,12);
      scene.add(new T.HemisphereLight(0xcff1e0,0x071b14,2.8));const light=new T.DirectionalLight(0xffe1a5,4);light.position.set(-5,9,3);scene.add(light);
      const sun=new T.Mesh(new T.SphereGeometry(1.4,32,24),new T.MeshBasicMaterial({color:0xffd168}));sun.position.set(-5,5,-7);scene.add(sun);
      const halo=new T.Mesh(new T.SphereGeometry(1.68,24,16),new T.MeshBasicMaterial({color:0xffdd7b,transparent:true,opacity:.09,side:T.BackSide}));halo.position.copy(sun.position);scene.add(halo);
      const array=new T.Group(),frameMaterial=new T.MeshStandardMaterial({color:0xa6b9c5,metalness:.85,roughness:.25}),cellMaterial=new T.MeshStandardMaterial({color:0x093a59,metalness:.62,roughness:.27});
      const frameGeometry=new T.BoxGeometry(1.85,.07,3),cellGeometry=new T.BoxGeometry(.405,.025,.44);
      const supportGeometry=new T.CylinderGeometry(.035,.035,.65,8),supportMaterial=new T.MeshStandardMaterial({color:0x70857b,metalness:.75,roughness:.4});
      for(let x=0;x<3;x++)for(let z=0;z<2;z++){
        const panel=new T.Group(),frame=new T.Mesh(frameGeometry,frameMaterial);panel.add(frame);
        for(let a=0;a<4;a++)for(let b=0;b<6;b++){const cell=new T.Mesh(cellGeometry,cellMaterial);cell.position.set((a-1.5)*.435,.05,(b-2.5)*.475);panel.add(cell);}
        for(const side of [-.65,.65]){const support=new T.Mesh(supportGeometry,supportMaterial);support.position.set(side,-.35,0);panel.add(support);}
        panel.position.set((x-1)*2.05,0,(z-.5)*3.25);panel.rotation.x=-.22;array.add(panel);
      }
      array.position.set(1,0,0);scene.add(array);
      const ground=new T.Mesh(new T.PlaneGeometry(45,45),new T.MeshStandardMaterial({color:0x0b291e,roughness:1}));ground.rotation.x=-Math.PI/2;ground.position.y=-.9;scene.add(ground);
      const path=new T.CatmullRomCurve3([new T.Vector3(-5,4,-6),new T.Vector3(-1,2,0),new T.Vector3(1,.25,1),new T.Vector3(5,.2,3),new T.Vector3(7,1,4)]);
      const tube=new T.Mesh(new T.TubeGeometry(path,48,.028,6,false),new T.MeshBasicMaterial({color:0xd7ed72,transparent:true,opacity:.5}));scene.add(tube);
      const sparks=Array.from({length:6},()=>new T.Mesh(new T.SphereGeometry(.08,8,8),new T.MeshBasicMaterial({color:0xf3ffc2})));sparks.forEach(s=>scene.add(s));
      const equipment=new T.Group();
      const inverter=new T.Mesh(new T.BoxGeometry(1.2,1.65,.5),new T.MeshStandardMaterial({color:0xe9efdf,metalness:.25,roughness:.45}));inverter.position.set(5,.3,1);equipment.add(inverter);
      const screen=new T.Mesh(new T.BoxGeometry(.7,.38,.025),new T.MeshBasicMaterial({color:0x78bda1}));screen.position.set(5,.6,1.265);equipment.add(screen);
      for(let i=0;i<4;i++){const vent=new T.Mesh(new T.BoxGeometry(.62,.018,.03),supportMaterial);vent.position.set(5,-.05-i*.09,1.265);equipment.add(vent);}
      for(let i=0;i<2;i++){const battery=new T.Mesh(new T.BoxGeometry(.7,1.1,.65),new T.MeshStandardMaterial({color:0x183f2c,metalness:.35,roughness:.5}));battery.position.set(4.5+i*.9,-.25,2.3);equipment.add(battery);}
      const building=new T.Group();building.position.set(7,.3,-2);
      const walls=new T.Mesh(new T.BoxGeometry(2,2,1.7),new T.MeshStandardMaterial({color:0x879b84,roughness:.85}));building.add(walls);
      const roof=new T.Mesh(new T.BoxGeometry(2.25,.15,2),frameMaterial);roof.position.y=1.075;building.add(roof);
      const roofPanel=new T.Mesh(new T.BoxGeometry(1.5,.06,1.3),cellMaterial);roofPanel.position.y=1.2;roofPanel.rotation.z=.12;building.add(roofPanel);
      for(let i=0;i<2;i++)for(let j=0;j<2;j++){const window=new T.Mesh(new T.BoxGeometry(.55,.5,.04),new T.MeshStandardMaterial({color:0xa8ce91,emissive:0x668437,emissiveIntensity:.3,roughness:.25}));window.position.set((i-.5)*.9,(j-.5)*.85,.87);building.add(window);}
      equipment.add(building);scene.add(equipment);
      const state={value:progress.current},cameraTarget=new T.Vector3(1,1,0);let last=-1,tween:ReturnType<typeof A.animate>|undefined;
      resize=()=>{const b=element.getBoundingClientRect();camera.aspect=b.width/Math.max(1,b.height);camera.updateProjectionMatrix();renderer.setSize(b.width,b.height,false);};const ro=new ResizeObserver(resize);ro.observe(element);resize();
      const render=(time:number)=>{
        raf=0;if(disposed||lost||!visible||document.visibilityState!=="visible")return;
        if(Math.abs(progress.current-last)>.003){last=progress.current;tween?.cancel();tween=A.animate(state,{value:last,duration:420,ease:"out(3)"});}
        const p=state.value,wideFactor=Math.max(1,Math.min(1.7,.9/camera.aspect));
        if(variant==="hero"){
          cameraTarget.set(2,1,-1);camera.position.set(2+9*wideFactor,1+7*wideFactor,-1+13*wideFactor);
        }else{
          cameraTarget.set(-1+7*p,1,-2+p);camera.position.set(cameraTarget.x+(7-4*p)*wideFactor,1+(7-3*p)*wideFactor,cameraTarget.z+(13-4*p)*wideFactor);
        }
        camera.lookAt(cameraTarget);array.rotation.y=-.12+p*.24;
        sun.scale.setScalar(1+(motion?Math.sin(time*.0007)*.015:0));halo.scale.setScalar(1+(motion?Math.sin(time*.0007)*.035:0));
        sparks.forEach((s,i)=>{s.position.copy(path.getPointAt(((motion?time*.000065:0)+i/6)%1));s.visible=p>.1;});tube.visible=p>.1;
        renderer.render(scene,camera);if(motion)raf=requestAnimationFrame(render);
      };
      start=()=>{if(!disposed&&!lost&&visible&&!raf&&document.visibilityState==="visible")raf=requestAnimationFrame(render);};
      const contextLost=(event:Event)=>{event.preventDefault();lost=true;setReady(false);cancelAnimationFrame(raf);raf=0;};renderer.domElement.addEventListener("webglcontextlost",contextLost);
      cancel=()=>{cancelAnimationFrame(raf);raf=0;};cleanup=()=>{tween?.cancel();ro.disconnect();renderer.domElement.removeEventListener("webglcontextlost",contextLost);const geometries=new Set<InstanceType<typeof T.BufferGeometry>>(),materials=new Set<InstanceType<typeof T.Material>>();scene.traverse(o=>{if(o instanceof T.Mesh){geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);}});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());renderer.dispose();renderer.domElement.remove();};setReady(true);start();
    }).catch(()=>setReady(false));
    const visibility=()=>{if(document.visibilityState==="hidden")cancel();else start();};document.addEventListener("visibilitychange",visibility);
    return()=>{disposed=true;cancel();observer.disconnect();cleanup();document.removeEventListener("visibilitychange",visibility);};
  },[motion,progress,variant]);
  return <div className={`solar-scene ${ready?"is-ready":""}`} aria-hidden="true"><div className="solar-scene-fallback"><span>SUNLIGHT → SOLAR → ENERGY</span></div><div className="solar-canvas" ref={host}/></div>;
}
