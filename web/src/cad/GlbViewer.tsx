/**
 * GlbViewer — shows a GLB file (e.g. the CadQuery/OpenCascade build from Boat, millimetres, Y up) with orbit controls,
 * lit with the same studio rig as CadViewer. Fills its parent. The camera frames the model once it has loaded.
 */
import * as THREE from "three";
import { Canvas, useThree } from "@react-three/fiber";
import { Bounds, ContactShadows, Environment, Lightformer, OrbitControls, useGLTF } from "@react-three/drei";
import { EffectComposer, N8AO, SMAA, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { Suspense, useEffect, useMemo } from "react";

function Model({ url }: { url: string }) {
  const { scene } = useGLTF(url);
  return <primitive object={scene} />;
}

/** Ground contact shadow sized from the loaded model. */
function Ground({ url }: { url: string }) {
  const { scene } = useGLTF(url);
  const { y, x, z, r } = useMemo(() => {
    const box = new THREE.Box3().setFromObject(scene);
    const c = box.getCenter(new THREE.Vector3());
    return { y: box.min.y, x: c.x, z: c.z, r: Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1) };
  }, [scene]);
  return <ContactShadows position={[x, y - r * 0.001, z]} scale={r * 5} far={r * 1.6} blur={2.8} opacity={0.7} resolution={512} frames={1} />;
}

function Backdrop() {
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 512;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const g = ctx.createRadialGradient(256, 210, 10, 256, 256, 380);
    g.addColorStop(0, "#5e5e5e");
    g.addColorStop(0.5, "#3b3b3b");
    g.addColorStop(1, "#1c1c1c");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    scene.background = tex;
    return () => {
      scene.background = null;
      tex.dispose();
    };
  }, [scene]);
  return null;
}

export function GlbViewer({ url, className, autoRotate }: { url: string; className?: string; autoRotate?: boolean }) {
  return (
    <div className={className}>
      <Canvas
        camera={{ position: [300, 240, 300], fov: 35, near: 0.5, far: 100_000 }}
        dpr={[1, 2]}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.NoToneMapping;
        }}
      >
        <Backdrop />
        <ambientLight intensity={0.12} />
        <hemisphereLight args={["#f2f3f5", "#1b1c1f", 0.3]} />
        <directionalLight position={[400, 600, 300]} intensity={2.1} />
        <directionalLight position={[120, 160, 900]} intensity={1.2} />
        <Environment resolution={512} frames={1}>
          <Lightformer form="rect" intensity={2.2} position={[0, 7, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[10, 10, 1]} />
          <Lightformer form="rect" intensity={1.6} position={[-7, 2.5, 3]} rotation={[0, Math.PI / 2.4, 0]} scale={[3, 12, 1]} />
          <Lightformer form="rect" intensity={1.2} position={[7, 2, -1]} rotation={[0, -Math.PI / 2.2, 0]} scale={[3, 12, 1]} />
          <Lightformer form="rect" intensity={0.9} position={[0, 2, -9]} scale={[18, 3, 1]} />
          <Lightformer form="rect" intensity={2.2} position={[0, 1.5, 9]} scale={[18, 6, 1]} />
        </Environment>
        <Suspense fallback={null}>
          <Bounds fit clip observe margin={1.25}>
            <Model url={url} />
          </Bounds>
          <Ground url={url} />
        </Suspense>
        <OrbitControls makeDefault autoRotate={autoRotate} autoRotateSpeed={0.6} />
        <EffectComposer multisampling={0} enableNormalPass={false}>
          <N8AO halfRes aoRadius={12} distanceFalloff={4} intensity={1} quality="medium" color="#000000" />
          <SMAA />
          <ToneMapping mode={ToneMappingMode.NEUTRAL} />
        </EffectComposer>
      </Canvas>
    </div>
  );
}
