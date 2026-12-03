/**
 * GlbViewer — shows a GLB file (e.g. the CadQuery/OpenCascade build from Boat, millimetres, Y up) with orbit controls.
 * Fills its parent. The camera frames the model once it has loaded.
 */
import { Canvas } from "@react-three/fiber";
import { Bounds, Environment, Lightformer, OrbitControls, useGLTF } from "@react-three/drei";
import { Suspense } from "react";

function Model({ url }: { url: string }) {
  const { scene } = useGLTF(url);
  return <primitive object={scene} />;
}

export function GlbViewer({ url, className, autoRotate }: { url: string; className?: string; autoRotate?: boolean }) {
  return (
    <div className={className}>
      <Canvas camera={{ position: [300, 240, 300], fov: 35, near: 0.5, far: 100_000 }} dpr={[1, 2]}>
        <color attach="background" args={["#0f1115"]} />
        <ambientLight intensity={0.35} />
        <directionalLight position={[400, 600, 300]} intensity={1.6} />
        <Environment resolution={128} frames={1}>
          <Lightformer form="rect" intensity={2.2} position={[0, 6, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[12, 12, 1]} />
          <Lightformer form="rect" intensity={1.2} position={[-8, 2, 2]} rotation={[0, Math.PI / 2, 0]} scale={[16, 3, 1]} />
          <Lightformer form="rect" intensity={1.0} position={[8, 1.5, -2]} rotation={[0, -Math.PI / 2, 0]} scale={[16, 2, 1]} />
        </Environment>
        <Suspense fallback={null}>
          <Bounds fit clip observe margin={1.2}>
            <Model url={url} />
          </Bounds>
        </Suspense>
        <OrbitControls makeDefault autoRotate={autoRotate} autoRotateSpeed={0.6} />
      </Canvas>
    </div>
  );
}
