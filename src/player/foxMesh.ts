import * as THREE from 'three';

export interface FoxPalette {
  coat: string;
  coatDark?: string;
  belly: string;
  paws: string;
}

export interface ArticulatedLeg {
  hip: THREE.Group;
  knee: THREE.Group;
  paw: THREE.Group;
  isFront: boolean;
}

export interface OrganicFoxRig {
  bodyPivot: THREE.Group;
  chestGroup: THREE.Group;
  pelvisGroup: THREE.Group;
  neckPivot: THREE.Group;
  headPivot: THREE.Group;
  noseMarker: THREE.Object3D;
  mouthSocket: THREE.Group;
  earLeft: THREE.Group;
  earRight: THREE.Group;
  eyelidLeft: THREE.Mesh;
  eyelidRight: THREE.Mesh;
  legs: {
    fl: ArticulatedLeg;
    fr: ArticulatedLeg;
    bl: ArticulatedLeg;
    br: ArticulatedLeg;
  };
  tailPivots: THREE.Group[];
}

/**
 * Helper to build a smooth organic tapered LatheGeometry segment along the Z axis (length `len`,
 * radii defined by profile pairs `[t in 0..1, radius]`).
 */
function createOrganicSegmentGeo(
  profile: [number, number][],
  len: number,
  radialSegs = 14,
  scaleX = 1,
  scaleY = 1,
): THREE.BufferGeometry {
  const pts = profile.map(([t, r]) => new THREE.Vector2(Math.max(0.0005, r), t * len));
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  // Rotate so lathe +Y runs along +Z (or caller can orient along -Z for tail)
  geo.rotateX(Math.PI / 2);
  if (scaleX !== 1 || scaleY !== 1) {
    geo.scale(scaleX, scaleY, 1);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a smooth, organic, stylized low-mid-poly fox rig with:
 * - Flexible 2-segment spine (chest + pelvis) for natural bending, galloping arch, and curled crescent rest
 * - Sculpted teardrop head, curved muzzle, expressive glossy eyes with catchlights + blinking eyelids
 * - 2-segment articulated legs (upper thigh/shoulder + knee/hock + rounded paw)
 * - 5-segment seamless plumed tail with fluffy snowy white tip
 */
export function buildOrganicFoxRig(
  palette: FoxPalette,
  options: { isBaby?: boolean; tailSegments?: number } = {},
): OrganicFoxRig {
  const isBaby = options.isBaby ?? false;
  const tailSegments = options.tailSegments ?? 5;

  const coatColor = new THREE.Color(palette.coat);
  const darkerCoat = palette.coatDark
    ? new THREE.Color(palette.coatDark)
    : coatColor.clone().offsetHSL(-0.01, 0.04, -0.06);

  const coatMat = new THREE.MeshStandardMaterial({
    color: coatColor,
    roughness: 0.78,
    metalness: 0.02,
    flatShading: false,
  });
  const coatBackMat = new THREE.MeshStandardMaterial({
    color: darkerCoat,
    roughness: 0.8,
    metalness: 0.02,
    flatShading: false,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: palette.belly,
    roughness: 0.82,
    metalness: 0.01,
    flatShading: false,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: palette.paws,
    roughness: 0.72,
    metalness: 0.04,
    flatShading: false,
  });
  const innerEarMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.belly).lerp(new THREE.Color('#e6b3a1'), 0.25),
    roughness: 0.86,
    flatShading: false,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: '#171210',
    roughness: 0.12,
    metalness: 0.15,
  });
  const catchlightMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });

  const bodyPivot = new THREE.Group();

  // -------------------------------------------------------------------------
  // 1. FLEXIBLE 2-PART SPINE: FRONT CHEST/SHOULDERS + REAR PELVIS/HIPS
  // -------------------------------------------------------------------------
  const chestGroup = new THREE.Group();
  chestGroup.position.set(0, 0.56, 0.06);
  bodyPivot.add(chestGroup);

  // Smooth sculpted ribcage / shoulders (centered slightly forward)
  const ribGeo = createOrganicSegmentGeo(
    [
      [0.0, 0.14],
      [0.18, 0.235],
      [0.45, 0.255],
      [0.72, 0.24],
      [0.92, 0.18],
      [1.0, 0.08],
    ],
    isBaby ? 0.62 : 0.72,
    16,
    isBaby ? 1.0 : 0.88,
    isBaby ? 0.96 : 0.92,
  );
  ribGeo.translate(0, 0, isBaby ? -0.18 : -0.2);
  const ribcage = new THREE.Mesh(ribGeo, coatMat);
  ribcage.castShadow = true;
  ribcage.receiveShadow = true;
  chestGroup.add(ribcage);

  // Soft warm shoulder saddle fur blend
  const saddle = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), coatBackMat);
  saddle.scale.set(0.92, 0.76, 1.38);
  saddle.position.set(0, 0.07, 0.12);
  saddle.castShadow = true;
  chestGroup.add(saddle);

  // Plush soft white chest ruff curving gracefully up toward throat
  const chestRuff = new THREE.Mesh(new THREE.SphereGeometry(0.23, 14, 12), whiteMat);
  chestRuff.scale.set(0.86, 0.92, 1.05);
  chestRuff.position.set(0, -0.03, isBaby ? 0.34 : 0.4);
  chestRuff.castShadow = true;
  chestGroup.add(chestRuff);

  // Soft cream underbelly blending ribcage to waist
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), whiteMat);
  belly.scale.set(0.86, 0.55, 1.95);
  belly.position.set(0, -0.14, 0.02);
  chestGroup.add(belly);

  // Rear pelvis / haunches pivoting smoothly behind the waist
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(0, 0.55, -0.06);
  bodyPivot.add(pelvisGroup);

  const hipGeo = createOrganicSegmentGeo(
    [
      [0.0, 0.06],
      [0.16, 0.185],
      [0.45, 0.235],
      [0.75, 0.225],
      [0.95, 0.16],
      [1.0, 0.08],
    ],
    isBaby ? 0.58 : 0.68,
    16,
    isBaby ? 0.98 : 0.88,
    0.92,
  );
  // Orient pelvis mesh extending backward (-Z)
  hipGeo.rotateY(Math.PI);
  hipGeo.translate(0, 0, 0.14);
  const pelvisMesh = new THREE.Mesh(hipGeo, coatMat);
  pelvisMesh.castShadow = true;
  pelvisMesh.receiveShadow = true;
  pelvisGroup.add(pelvisMesh);

  // Rounded haunch flank muscles for organic silhouette
  for (const side of [-1, 1]) {
    const haunch = new THREE.Mesh(new THREE.SphereGeometry(0.165, 12, 10), coatMat);
    haunch.scale.set(0.75, 1.05, 1.25);
    haunch.position.set(side * 0.11, -0.04, isBaby ? -0.25 : -0.32);
    haunch.castShadow = true;
    pelvisGroup.add(haunch);
  }

  // -------------------------------------------------------------------------
  // 2. GRACEFUL NECK & SCULPTED ORGANIC FOX HEAD
  // -------------------------------------------------------------------------
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 0.1, isBaby ? 0.34 : 0.42);
  chestGroup.add(neckPivot);

  // Tapered curved neck connecting shoulders smoothly to skull
  const neckMesh = new THREE.Mesh(
    createOrganicSegmentGeo(
      [
        [0.0, 0.175],
        [0.5, 0.15],
        [1.0, 0.125],
      ],
      isBaby ? 0.2 : 0.26,
      12,
      0.92,
      0.95,
    ),
    coatMat,
  );
  neckMesh.rotation.x = -0.62;
  neckMesh.position.set(0, -0.02, -0.04);
  neckMesh.castShadow = true;
  neckPivot.add(neckMesh);

  const throatFur = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 10), whiteMat);
  throatFur.scale.set(0.88, 1.0, 0.92);
  throatFur.position.set(0, -0.03, 0.08);
  neckPivot.add(throatFur);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, isBaby ? 0.12 : 0.15, isBaby ? 0.1 : 0.13);
  if (isBaby) headPivot.scale.setScalar(1.18);
  neckPivot.add(headPivot);

  // Smooth oval skull
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 14), coatMat);
  skull.scale.set(1.06, 0.88, 1.12);
  skull.position.set(0, 0.05, 0.04);
  skull.castShadow = true;
  headPivot.add(skull);

  // Soft fluffy cheek ruffs sweeping back gracefully
  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), whiteMat);
    cheek.scale.set(1.15, 0.72, 1.05);
    cheek.position.set(side * 0.165, -0.025, 0.05);
    cheek.rotation.y = side * -0.25;
    cheek.rotation.z = side * -0.18;
    headPivot.add(cheek);
  }

  // Smooth sculpted fox muzzle (tapered rounded bridge + soft lower chin)
  const muzzleGeo = createOrganicSegmentGeo(
    [
      [0.0, 0.145],
      [0.35, 0.115],
      [0.72, 0.075],
      [0.94, 0.048],
      [1.0, 0.025],
    ],
    isBaby ? 0.3 : 0.38,
    14,
    0.96,
    0.82,
  );
  const muzzle = new THREE.Mesh(muzzleGeo, coatMat);
  muzzle.position.set(0, 0.005, 0.14);
  muzzle.rotation.x = 0.06;
  muzzle.castShadow = true;
  headPivot.add(muzzle);

  const lowerJaw = new THREE.Mesh(
    createOrganicSegmentGeo(
      [
        [0.0, 0.11],
        [0.5, 0.075],
        [0.9, 0.042],
        [1.0, 0.02],
      ],
      isBaby ? 0.25 : 0.32,
      12,
      0.92,
      0.62,
    ),
    whiteMat,
  );
  lowerJaw.position.set(0, -0.045, 0.14);
  headPivot.add(lowerJaw);

  // Glossy dark button nose tip
  const noseZ = isBaby ? 0.44 : 0.52;
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), eyeMat);
  nose.scale.set(1.15, 0.85, 0.9);
  nose.position.set(0, 0.005, noseZ);
  headPivot.add(nose);

  const noseMarker = new THREE.Object3D();
  noseMarker.position.set(0, 0.06, noseZ + 0.01);
  headPivot.add(noseMarker);

  const mouthSocket = new THREE.Group();
  mouthSocket.position.set(0, -0.055, noseZ - 0.08);
  headPivot.add(mouthSocket);

  // Expressive glossy eyes with subtle specular catchlights + blinking eyelids!
  const eyeRadius = isBaby ? 0.043 : 0.036;
  const createEye = (side: number) => {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(side * 0.135, 0.09, 0.185);
    const eyeball = new THREE.Mesh(new THREE.SphereGeometry(eyeRadius, 12, 10), eyeMat);
    eyeGroup.add(eyeball);

    // Bright catchlight glint makes the fox instantly warm & alive
    const glint = new THREE.Mesh(new THREE.SphereGeometry(eyeRadius * 0.32, 6, 6), catchlightMat);
    glint.position.set(side * eyeRadius * 0.35, eyeRadius * 0.38, eyeRadius * 0.78);
    eyeGroup.add(glint);

    // Upper eyelid dome that smoothly rotates closed for blinking
    const lidGeo = new THREE.SphereGeometry(eyeRadius * 1.12, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const lid = new THREE.Mesh(lidGeo, coatMat);
    lid.rotation.x = -0.95; // open position
    eyeGroup.add(lid);

    headPivot.add(eyeGroup);
    return lid;
  };
  const eyelidLeft = createEye(1);
  const eyelidRight = createEye(-1);

  // Sculpted organic teardrop ears with soft cupped cream interior and charcoal tip
  const buildOrganicEar = (side: number): THREE.Group => {
    const ear = new THREE.Group();
    ear.position.set(side * 0.135, 0.185, -0.01);
    if (isBaby) ear.scale.setScalar(1.22);
    ear.rotation.z = -side * 0.2;
    ear.rotation.y = side * 0.18;

    // Smooth curved outer pinna via Lathe
    const earOuterGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.085, 0.0),
        new THREE.Vector2(0.095, 0.07),
        new THREE.Vector2(0.076, 0.16),
        new THREE.Vector2(0.042, 0.24),
        new THREE.Vector2(0.008, 0.3),
      ],
      12,
    );
    earOuterGeo.scale(1.0, 1.0, 0.52);
    earOuterGeo.computeVertexNormals();
    const earOuter = new THREE.Mesh(earOuterGeo, coatMat);
    earOuter.castShadow = true;
    ear.add(earOuter);

    // Charcoal ear tip cap
    const tipGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.05, 0.2),
        new THREE.Vector2(0.036, 0.25),
        new THREE.Vector2(0.007, 0.305),
      ],
      10,
    );
    tipGeo.scale(1.02, 1.0, 0.54);
    const earTip = new THREE.Mesh(tipGeo, darkMat);
    ear.add(earTip);

    // Soft pale inner ear cup
    const innerGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.052, 0.03),
        new THREE.Vector2(0.056, 0.11),
        new THREE.Vector2(0.032, 0.19),
        new THREE.Vector2(0.004, 0.23),
      ],
      10,
    );
    innerGeo.scale(0.95, 1.0, 0.28);
    const earInner = new THREE.Mesh(innerGeo, innerEarMat);
    earInner.position.set(0, 0, 0.025);
    ear.add(earInner);

    headPivot.add(ear);
    return ear;
  };
  const earLeft = buildOrganicEar(1);
  const earRight = buildOrganicEar(-1);

  // -------------------------------------------------------------------------
  // 3. TWO-SEGMENT ARTICULATED LEGS WITH KNEES/ELBOWS & SOFT PAWS
  // -------------------------------------------------------------------------
  const upperLen = isBaby ? 0.21 : 0.25;
  const lowerLen = isBaby ? 0.19 : 0.24;

  const upperGeo = new THREE.CapsuleGeometry(0.058, upperLen - 0.08, 6, 10);
  upperGeo.translate(0, -upperLen * 0.5, 0);

  const lowerGeo = new THREE.CapsuleGeometry(0.044, lowerLen - 0.06, 6, 10);
  lowerGeo.translate(0, -lowerLen * 0.5, 0);

  const pawGeo = new THREE.SphereGeometry(0.056, 10, 8);
  pawGeo.scale(0.92, 0.62, 1.32);

  const makeLeg = (
    parent: THREE.Group,
    x: number,
    y: number,
    z: number,
    isFront: boolean,
  ): ArticulatedLeg => {
    const hip = new THREE.Group();
    hip.position.set(x, y, z);

    const upper = new THREE.Mesh(upperGeo, coatMat);
    upper.castShadow = true;
    hip.add(upper);

    const knee = new THREE.Group();
    knee.position.set(0, -upperLen + 0.02, 0);
    hip.add(knee);

    const lower = new THREE.Mesh(lowerGeo, darkMat);
    lower.castShadow = true;
    knee.add(lower);

    const paw = new THREE.Group();
    paw.position.set(0, -lowerLen + 0.015, 0.025);
    const pawMesh = new THREE.Mesh(pawGeo, darkMat);
    pawMesh.castShadow = true;
    paw.add(pawMesh);
    knee.add(paw);

    parent.add(hip);
    return { hip, knee, paw, isFront };
  };

  const legX = isBaby ? 0.15 : 0.145;
  const fl = makeLeg(chestGroup, legX, -0.1, isBaby ? 0.24 : 0.3, true);
  const fr = makeLeg(chestGroup, -legX, -0.1, isBaby ? 0.24 : 0.3, true);
  const bl = makeLeg(pelvisGroup, legX, -0.09, isBaby ? -0.26 : -0.34, false);
  const br = makeLeg(pelvisGroup, -legX, -0.09, isBaby ? -0.26 : -0.34, false);

  // -------------------------------------------------------------------------
  // 4. SEAMLESS MULTI-SEGMENT PLUMED FOX TAIL
  // -------------------------------------------------------------------------
  const tailPivots: THREE.Group[] = [];
  // Smooth overlapping bulbous fur segments forming a lush feathery fox brush
  const tailSpecs =
    tailSegments === 5
      ? [
          { r0: 0.09, rMid: 0.145, r1: 0.155, len: 0.26, mat: coatMat },
          { r0: 0.145, rMid: 0.19, r1: 0.175, len: 0.28, mat: coatMat },
          { r0: 0.17, rMid: 0.185, r1: 0.155, len: 0.27, mat: coatMat },
          { r0: 0.15, rMid: 0.145, r1: 0.1, len: 0.26, mat: whiteMat },
          { r0: 0.1, rMid: 0.068, r1: 0.012, len: 0.25, mat: whiteMat },
        ]
      : [
          { r0: 0.095, rMid: 0.165, r1: 0.17, len: 0.32, mat: coatMat },
          { r0: 0.165, rMid: 0.18, r1: 0.135, len: 0.32, mat: coatMat },
          { r0: 0.135, rMid: 0.11, r1: 0.012, len: 0.34, mat: whiteMat },
        ];

  let tailParent: THREE.Object3D = pelvisGroup;
  for (let i = 0; i < tailSpecs.length; i++) {
    const spec = tailSpecs[i];
    const pivot = new THREE.Group();
    if (i === 0) {
      pivot.position.set(0, 0.03, isBaby ? -0.4 : -0.49);
    } else {
      // Overlap slightly so bend joints look 100% continuous and plush!
      pivot.position.set(0, 0, -tailSpecs[i - 1].len * 0.78);
    }

    const segGeo = createOrganicSegmentGeo(
      [
        [0.0, spec.r0],
        [0.35, spec.rMid],
        [0.72, spec.rMid * 0.96],
        [1.0, spec.r1],
      ],
      spec.len,
      14,
      isBaby ? 1.08 : 0.96,
      isBaby ? 1.08 : 1.0,
    );
    // Point tail segment backward along -Z
    segGeo.rotateY(Math.PI);

    const mesh = new THREE.Mesh(segGeo, spec.mat);
    mesh.castShadow = true;
    pivot.add(mesh);

    tailParent.add(pivot);
    tailParent = pivot;
    tailPivots.push(pivot);
  }

  return {
    bodyPivot,
    chestGroup,
    pelvisGroup,
    neckPivot,
    headPivot,
    noseMarker,
    mouthSocket,
    earLeft,
    earRight,
    eyelidLeft,
    eyelidRight,
    legs: { fl, fr, bl, br },
    tailPivots,
  };
}
