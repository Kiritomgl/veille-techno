// Décor 3D de l'en-tête, chargé à part (lazy) :
//  1. un fond ShaderGradient (relief liquide sombre, très lent) ;
//  2. le « noyau de menace » en React Three Fiber, qui traduit les données en mouvement :
//     - il bat plus vite et vire du vert à l'orange quand le nombre de failles KEV monte ;
//     - chaque faille « À patcher » non lue de la semaine est un satellite en orbite.
import * as THREE from 'three';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { ShaderGradient, ShaderGradientCanvas } from '@shadergradient/react';

// ShaderGradient 2.4 inclut un morceau de shader retiré des versions récentes de three.js.
if (!('cube_uv_reflection_fragment' in THREE.ShaderChunk)) THREE.ShaderChunk.cube_uv_reflection_fragment = '';

const PALETTES = {
  sombre: {
    calme: '#c6ff3d', alerte: '#ff5a1f', melange: THREE.AdditiveBlending,
    fond: { color1: '#25361a', color2: '#0b0e0c', color3: '#14201b', brightness: 1 },
    fondChaud: '#3a2414',
  },
  clair: {
    calme: '#3d6a00', alerte: '#c2360a', melange: THREE.NormalBlending,
    fond: { color1: '#cfdcbc', color2: '#eceee7', color3: '#dfe3d6', brightness: 1.1 },
    fondChaud: '#ecd3c0',
  },
};

// ---------------------------------------------------------------- utilitaires
function useMouvementReduit() {
  const [reduit, setReduit] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const maj = () => setReduit(mq.matches);
    mq.addEventListener('change', maj);
    return () => mq.removeEventListener('change', maj);
  }, []);
  return reduit;
}

/** Visible à l'écran ET onglet actif : sinon on coupe le rendu (batterie). */
function useVisible(ref) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    let dansLaVue = true;
    const maj = () => setVisible(dansLaVue && !document.hidden);
    const obs = new IntersectionObserver(([e]) => { dansLaVue = e.isIntersecting; maj(); });
    if (ref.current) obs.observe(ref.current);
    document.addEventListener('visibilitychange', maj);
    return () => { obs.disconnect(); document.removeEventListener('visibilitychange', maj); };
  }, [ref]);
  return visible;
}

// Position du doigt / de la souris, partagée hors React (pas de re-rendu).
const pointeur = { x: 0, y: 0 };
function suivrePointeur(e) {
  pointeur.x = (e.clientX / innerWidth) * 2 - 1;
  pointeur.y = (e.clientY / innerHeight) * 2 - 1;
}

/** Points répartis régulièrement sur une sphère (spirale de Fibonacci). */
function sphereFibonacci(n, rayon) {
  const pos = new Float32Array(n * 3);
  const or = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(or * i) * r * rayon, y * rayon, Math.sin(or * i) * r * rayon], i * 3);
  }
  return pos;
}

// ---------------------------------------------------------------- le noyau
function Noyau({ kev, ouverts, palette, fige }) {
  const groupe = useRef();
  const coque = useRef();
  const coeur = useRef();
  const halo = useRef();
  const anneaux = useRef();
  const satellites = useRef([]);

  const intensite = Math.min(kev / 15, 1); // 15 failles KEV ou plus = alerte maximale
  const couleur = useMemo(
    () => new THREE.Color(palette.calme).lerp(new THREE.Color(palette.alerte), intensite),
    [palette, intensite],
  );
  const frequence = 0.35 + intensite * 1.25; // battements par seconde
  const points = useMemo(() => sphereFibonacci(720, 1.05), []);
  const orbites = useMemo(
    () => Array.from({ length: Math.min(ouverts, 12) }, (_, i) => ({
      rayon: 1.65 + (i % 3) * 0.18,
      vitesse: 0.22 + ((i * 37) % 10) / 45,
      phase: i * 2.399,
      inclinaison: [((i * 53) % 180) * (Math.PI / 180) * 0.6 - 0.5, 0, ((i * 29) % 90) * (Math.PI / 180) - 0.7],
    })),
    [ouverts],
  );

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const g = groupe.current;
    if (!g) return;
    // Rotation lente + léger suivi du doigt (parallaxe).
    g.rotation.y += delta * 0.12;
    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, pointeur.y * 0.25, 3, delta);
    g.position.x = THREE.MathUtils.damp(g.position.x, pointeur.x * 0.15, 3, delta);
    coque.current.rotation.x -= delta * 0.05;

    // Battement : une impulsion nette puis un relâchement, comme un moniteur cardiaque.
    const phase = (t * frequence) % 1;
    const battement = Math.exp(-phase * 6);
    coeur.current.scale.setScalar(0.24 + battement * 0.1);
    halo.current.scale.setScalar(0.42 + battement * 0.55);
    halo.current.material.opacity = 0.08 + battement * 0.28;
    anneaux.current.rotation.z += delta * 0.3;

    orbites.forEach((o, i) => {
      const m = satellites.current[i];
      if (!m) return;
      const a = o.phase + t * o.vitesse;
      m.position.set(Math.cos(a) * o.rayon, 0, Math.sin(a) * o.rayon);
    });
  });

  // Rendu figé (mouvement réduit) : un seul calcul, pose fixe lisible.
  useEffect(() => { if (fige) groupe.current.rotation.set(0.35, 0.6, 0); }, [fige]);

  const transparent = { transparent: true, depthWrite: false, blending: palette.melange, toneMapped: false };
  return (
    <group ref={groupe}>
      {/* Coque filaire : le « périmètre » surveillé */}
      <mesh ref={coque}>
        <icosahedronGeometry args={[1.32, 1]} />
        <meshBasicMaterial color={couleur} wireframe opacity={0.42} {...transparent} />
      </mesh>
      {/* Nuage de points : les actifs du parc */}
      <points>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[points, 3]} />
        </bufferGeometry>
        <pointsMaterial color={couleur} size={0.022} sizeAttenuation opacity={0.75} {...transparent} />
      </points>
      {/* Cœur qui bat et son halo */}
      <mesh ref={coeur}>
        <icosahedronGeometry args={[1, 3]} />
        <meshBasicMaterial color={couleur} toneMapped={false} />
      </mesh>
      <mesh ref={halo}>
        <sphereGeometry args={[1, 32, 32]} />
        <meshBasicMaterial color={couleur} opacity={0.2} {...transparent} />
      </mesh>
      {/* Anneaux de « balayage radar » */}
      <group ref={anneaux} rotation={[Math.PI / 2.3, 0, 0]}>
        <mesh>
          <torusGeometry args={[2.15, 0.004, 6, 160]} />
          <meshBasicMaterial color={couleur} opacity={0.55} {...transparent} />
        </mesh>
        <mesh rotation={[0, 0, 1]}>
          <torusGeometry args={[2.35, 0.003, 6, 160, Math.PI * 0.6]} />
          <meshBasicMaterial color={couleur} opacity={0.9} {...transparent} />
        </mesh>
      </group>
      {/* Un satellite par faille à patcher non lue */}
      {orbites.map((o, i) => (
        <group key={i} rotation={o.inclinaison}>
          <mesh ref={(m) => { satellites.current[i] = m; }}>
            <octahedronGeometry args={[0.055, 0]} />
            <meshBasicMaterial color={palette.alerte} toneMapped={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- la scène
export default function Scene3D({ kev, ouverts, theme }) {
  const conteneur = useRef();
  const visible = useVisible(conteneur);
  const reduit = useMouvementReduit();
  const palette = PALETTES[theme] ?? PALETTES.sombre;
  const anime = visible && !reduit;
  // Fond : la couleur principale se réchauffe aussi avec le nombre de failles KEV.
  const color1 = useMemo(
    () => '#' + new THREE.Color(palette.fond.color1).lerp(new THREE.Color(palette.fondChaud), Math.min(kev / 15, 1) * 0.7).getHexString(),
    [palette, kev],
  );

  useEffect(() => {
    addEventListener('pointermove', suivrePointeur, { passive: true });
    return () => removeEventListener('pointermove', suivrePointeur);
  }, []);

  return (
    <div ref={conteneur} className="scene">
      <div className="scene-fond">
        <ShaderGradientCanvas pointerEvents="none" pixelDensity={1} fov={45} powerPreference="low-power">
          <ShaderGradient
            control="props"
            type="waterPlane"
            animate={anime ? 'on' : 'off'}
            uTime={reduit ? 2 : 0}
            uSpeed={0.06}
            uStrength={1.8}
            uDensity={1.3}
            uFrequency={5.5}
            uAmplitude={0}
            color1={color1}
            color2={palette.fond.color2}
            color3={palette.fond.color3}
            brightness={palette.fond.brightness}
            reflection={0.1}
            positionX={0} positionY={0} positionZ={0}
            rotationX={50} rotationY={0} rotationZ={-60}
            cAzimuthAngle={180} cPolarAngle={80} cDistance={2.8} cameraZoom={1}
            lightType="3d"
            grain="off"
            enableTransition={false}
          />
        </ShaderGradientCanvas>
      </div>
      <div className="scene-noyau">
        <Canvas
          frameloop={anime ? 'always' : 'demand'}
          dpr={[1, 1.75]}
          camera={{ position: [0, 0, 6], fov: 40 }}
          gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
          style={{ pointerEvents: 'none' }}
        >
          <Noyau kev={kev} ouverts={ouverts} palette={palette} fige={reduit} />
        </Canvas>
      </div>
    </div>
  );
}
