# 3D ASCII Koi Engine — The Math Side

This document explains every mathematical piece behind [asciiKoiEngine.ts](../src/lib/asciiKoiEngine.ts). No 3D engine is used—only analytical geometry, trigonometry, linear algebra, and a 1D Z-buffer.

---

## 1. Coordinate Systems & Perspective Projection

### World Space
- `x`: horizontal across the viewport (`0` to `worldW`, in CSS pixels).
- `y`: vertical down the viewport (`0` to `worldH`, in CSS pixels).
- `z`: depth into the pond:
  - `z = 0`: water surface.
  - `z > 0`: deeper underwater.
  - `z = Z_BOTTOM` (`300`): pond floor.
- The overhead pinhole camera sits above the center of the pond at:
  $$\mathbf{C} = \left(\frac{\text{worldW}}{2},\; \frac{\text{worldH}}{2},\; -\text{CAM\_Z}\right), \quad \text{CAM\_Z} = 340$$

### Perspective Projection
For any 3D world point $(w_x, w_y, w_z)$ with $\text{CAM\_Z} + w_z > 1$:
$$\text{scale} = \frac{\text{CAM\_Z}}{\text{CAM\_Z} + w_z}$$
$$s_x = \frac{\text{worldW}}{2} + \left(w_x - \frac{\text{worldW}}{2}\right) \cdot \text{scale}, \qquad s_y = \frac{\text{worldH}}{2} + \left(w_y - \frac{\text{worldH}}{2}\right) \cdot \text{scale}$$

Points nearer the surface ($w_z \approx 0$) have $\text{scale} \approx 1$; deeper points ($w_z$ larger) shrink toward the screen center. Screen coordinates map to ASCII grid indices:
$$\text{col} = \text{round}\!\left(\frac{s_x}{\text{cellWidth}}\right), \qquad \text{row} = \text{round}\!\left(\frac{s_y}{\text{cellHeight}}\right)$$

Because $w_x$ and $w_y$ are both in isotropic CSS-pixel units and divided separately by `cellWidth` and `cellHeight`, circles and fish proportions stay geometrically accurate regardless of font aspect ratio.

---

## 2. Parametric 3D Koi Surface

Each koi is defined in local body space over two parameters:
- **Spine parameter** $s \in [0, 1]$ (`sSteps = 84`): $s = 0$ is the snout, $s = 1$ is the tail tip.
- **Cross-section angle** $\alpha \in [-\frac{\pi}{2}, +\frac{\pi}{2}]$ (`aSteps = 27`): traces the upper dorsal arch from left edge to right edge.

### Analytical Body Profile
1. **Half-width** `bodyWidth(s)` (scaled by $W = \text{length} \cdot \text{widthScale}$):
   - Snout ($s < 0.25$): $0.135 \cdot \sin^{0.72}\!\left(\frac{s}{0.25} \cdot \frac{\pi}{2}\right)$ — rounded head.
   - Torso ($0.25 \le s < 0.80$): $0.135 \cdot \left(0.20 + 0.80 \cdot \cos^{1.18}\!\left(\frac{s - 0.25}{0.55} \cdot \frac{\pi}{2}\right)\right)$ — tapers to tail peduncle.
   - Caudal tail ($s \ge 0.80$): $0.135 \cdot \left(0.20 + 0.62 \cdot \sin\!\left(\frac{s - 0.80}{0.20} \cdot 0.62\pi\right)\right)$ — flares into the tail fin, with a central V-notch cut out for $s > 0.90$ when $|\text{lat}| < \frac{s - 0.90}{0.10} \cdot 0.45$.

2. **Dorsal height** `bodyHeight(s)` (scaled by $L = \text{length}$):
   - Same smooth sine/cosine dome peaking around $s = 0.26$ ($0.105 L$) and flattening to $0.004 L$ across the tail ($s \ge 0.80$).

3. **Cross-section point** before bending:
   $$\text{lat} = \sin(\alpha) \in [-1, 1]$$
   $$\text{crossY} = \text{lat} \cdot \text{bw}, \qquad \text{crossZ} = -\cos(\alpha) \cdot \text{bh}$$
   (Negative $z$ points upward toward the camera.)

---

## 3. Trigonometric Swimming Undulation & Perpendicular Cross-Sections

A fish swims by propagating a traveling wave from head to tail with amplitude growing nonlinearly toward the tail ($s^{1.55}$):
$$\text{sway}(s) = A \cdot s^{1.55} \cdot \sin(\phi - 4.8s) - H \cdot (1 - s) \cdot \sin(\phi)$$
where $A = 0.145 L$, $H = 0.022 L$ (subtle counter-sway at the head), and $\phi = \text{phase}$.

### Why We Differentiate `sway(s)`
If cross-sections stayed parallel to the $y$-axis while the spine bent, the fish would shear unnaturally at large tail angles. Instead, we take the analytical derivative with respect to $s$:
$$\frac{d\,\text{sway}}{ds} = A \left(1.55\, s^{0.55} \sin(\phi - 4.8s) - 4.8\, s^{1.55} \cos(\phi - 4.8s)\right) + H \sin(\phi)$$

Along increasing $s$, the spine moves by $\Delta x = -L\,\Delta s$ and $\Delta y = \frac{d\,\text{sway}}{ds}\,\Delta s$. The local bend angle is:
$$\theta_{\text{bend}} = \operatorname{atan2}\!\left(-\frac{d\,\text{sway}}{ds},\; L\right)$$

Rotating each cross-section offset $(0, \text{crossY})$ by $\theta_{\text{bend}}$ keeps every slice perpendicular to the curved spine:
$$l_x = \text{spineX} - \text{crossY} \cdot \sin(\theta_{\text{bend}}), \qquad l_y = \text{sway}(s) + \text{crossY} \cdot \cos(\theta_{\text{bend}}), \qquad l_z = \text{crossZ}$$

The local surface normal $(0, \text{lat}, -\cos\alpha)$ is normalized and rotated by the same $\theta_{\text{bend}}$.

---

## 4. 3D Euler Rotations (Roll → Pitch → Yaw)

Every local point $(l_x, l_y, l_z)$ and normal $(l_{nx}, l_{ny}, l_{nz})$ is transformed into world space in three steps:

1. **Roll** ($\rho$ around local $X$, banking into turns):
   $$y_1 = l_y \cos\rho - l_z \sin\rho, \qquad z_1 = l_y \sin\rho + l_z \cos\rho$$
2. **Pitch** ($p$ around local $Y$, tilting up/down when changing depth):
   $$x_2 = l_x \cos p + z_1 \sin p, \qquad z_2 = -l_x \sin p + z_1 \cos p$$
3. **Yaw** ($\psi$ around world $Z$, heading in the pond) + translation:
   $$w_x = f_x + x_2 \cos\psi - y_1 \sin\psi, \qquad w_y = f_y + x_2 \sin\psi + y_1 \cos\psi, \qquad w_z = f_z + z_2$$

The exact same rotation is applied to the surface normal to produce $(w_{nx}, w_{ny}, w_{nz})$.

---

## 5. Directional Lighting, Caustics & Beer–Lambert Depth Fog

A normalized light ray travels downward into the water along:
$$\hat{\mathbf{L}} = \frac{(0.35,\; 0.45,\; 0.85)}{\|(0.35,\; 0.45,\; 0.85)\|}$$

- **Lambertian diffuse**:
  $$n \cdot l = \operatorname{clamp}\!\left(-(w_{nx} L_x + w_{ny} L_y + w_{nz} L_z),\; 0,\; 1\right)$$
- **Shallow specular highlight** ($w_z < 52$):
  $$\text{spec} = (n \cdot l)^{10} \cdot 0.28 \cdot \frac{52 - w_z}{52}$$
- **Surface caustic shimmer on koi backs** ($w_z < 60$, body only):
  $$\text{caustic} = \max\!\big(0,\; \sin(0.055 w_x + 1.5 t)\cos(0.055 w_y - 1.2 t)\big) \cdot 0.16 \cdot \frac{60 - w_z}{60}$$
- **Dorsal scale texture** ($0.20 < s < 0.78$):
  $$\text{scaleTex} = 0.07 \cdot \sin(92 s)\cos(16 \cdot \text{lat})$$
  Added to luminance before indexing `DENSITY_RAMP`, creating subtle diamond scale patterns.

### Beer–Lambert Pond Absorption
Water absorbs red/orange light exponentially with depth $d = \operatorname{clamp}(w_z / Z_{\text{BOTTOM}}, 0, 1)$:
$$\text{absorb} = 1 - e^{-1.75 d}$$
$$\mathbf{C}_{\text{out}} = (1 - \text{absorb})\,\mathbf{C}_{\text{lit}} + \text{absorb}\,(10, 38, 30)$$
Deeper fish naturally fade toward the dark emerald pond color $(10, 38, 30)$.

---

## 6. 3D Ray–Plane Shadow Projection

For any fish point $(w_x, w_y, w_z)$ above the floor ($w_z < Z_{\text{BOTTOM}} - 2$), we cast a ray in direction $\hat{\mathbf{L}}$ onto the horizontal plane $z = Z_{\text{BOTTOM}}$:
$$w_z + t L_z = Z_{\text{BOTTOM}} \implies t = \frac{Z_{\text{BOTTOM}} - w_z}{L_z}$$
$$\text{shadow}_x = w_x + t L_x, \qquad \text{shadow}_y = w_y + t L_y$$

- When the fish is near the surface, $t$ is large, so the shadow is offset far to the lower-right and rendered softer/sparser (`.` with lower alpha).
- When the fish is near the floor, $t \to 0$, so the shadow sits directly beneath the fish and is darker (`:`).
- Shadows are written to `zBuf` at depth `Z_BOTTOM + 1` (with a 1-cell penumbra at `Z_BOTTOM + 2`), so they never overwrite fish geometry.

---

## 7. Water Wave Interference & Ripples

1. **Ambient caustics** (evaluated on empty cells):
   $$v(c, r, t) = \sin(0.11 c + 0.7 t)\cos(0.16 r - 0.55 t) + \sin(0.08(c - r) + 0.9 t)$$
   Cells where $v > 1.32$ render subtle emerald glyphs (`~`, `-`, `,`, `.`).

2. **Surface ripples** (emitted when $f_z < 38$ or on pointer move):
   Each ripple has an expanding radius $r = \text{age} \cdot \text{speed}$ and fade factor $\text{fade} = (1 - \text{age}/\text{maxAge}) \cdot \text{strength}$. Within the bounding box $r \pm \text{band}$ ($\text{band} = 24$), for distance $d = \sqrt{\Delta x^2 + \Delta y^2}$ and $\Delta d = d - r$:
   $$\text{wave} = \sin(0.72\,\Delta d) \cdot \exp\!\left(-\frac{\Delta d^2}{0.45\,\text{band}^2}\right) \cdot \text{fade}$$
   The polar angle $\operatorname{atan2}(\Delta y, \Delta x)$ selects directional ASCII arcs `(`, `)`, `~`, `-`, `'`, `.` so rings curve naturally around their origin.

---

## 8. Autonomous Steering & Kinematics

Each fish updates with clamped timestep $\Delta t \le 0.05$:
- **Separation**: Pairwise inverse-distance repulsion within `minSep = 88` world units (disabled when stalking the cursor).
- **Heading**: Shortest wrapped angular error $\Delta\psi = \text{wrapAngle}(\psi_{\text{desired}} - \psi)$ drives angular velocity $\omega$ via a clamped proportional controller; $\psi \leftarrow \psi + \omega \Delta t$.
- **Depth & Attitude**: Spring toward `targetZ` plus sinusoidal drift $\sin(0.7t + 1.9i)$, with:
  $$\text{pitch} \leftarrow \operatorname{atan2}\!\left(\frac{dz}{dt},\; \text{speed}\right) \cdot 0.7, \qquad \text{roll} \leftarrow -0.28\,\omega$$
- **Swim speed**: Pulses with the tail beat $0.9 + 0.16\sin(2\phi)$, multiplied by `2.85` when stalking the cursor and `1.25` when carrying it.
