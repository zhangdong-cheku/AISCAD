<div align="center">

# AISCAD

**Design Machines That Move — With Parametric Code**  
Parametric 3D CAD · `.scadz` Disassemblable Multi-Part Assemblies · Rigid-Body & Contact Physics Simulation · Voxel FEM Stress Analysis · Offline Local AI CAD Synthesis

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](./LICENSE)
[![Version](https://img.shields.io/badge/Version-0.3.0-2563eb.svg)](./VERSION)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011%20%7C%20Win7%20Compat-0f766e.svg)](#quick-start-portable-green-packages)
[![Engine](https://img.shields.io/badge/Geometry-OpenSCAD%20Manifold-7c3aed.svg)](#architecture)

**English** | [简体中文](./README.md)

</div>

---

![AISCAD English Studio Workspace & Universal Joint Mechanism](./docs/screenshots/02-studio-english-ui.png)

## Overview

**AISCAD** is an open-source, portable parametric 3D CAD, multi-part assembly, and mechanical simulation studio built for robotics engineering, mechanical design, and interactive STEM education (created by **MOOC2.AI · ZhangGong Garage** and released under the **[MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE)**).

Powered by a **zero-port in-process WebView2 virtual host**, AISCAD unifies the native C++ **OpenSCAD Manifold** boolean geometry kernel, a lossless **`.scadz` single-file multi-part assembly format**, **MuJoCo & Rapier** rigid-body and contact-transmission physics, **Voxel Finite Element Stress Analysis (FEM)**, and an offline native C++ **`Nanbeige4.3-3B` parametric CAD AI pipeline** inside a single green portable folder that runs out of the box with zero installation.

---

## Key Features

- **Disassemblable Multi-Part Assemblies (Lossless `.scad` ⇄ `.scadz` Conversion)**: Automatically decomposes monolithic `.scad` scripts via AST & CSG boolean distribution into individually selectable, colorable, matable 3D components with live axial/radial exploded views, and exports back to 100% standalone `.scad`.
- **Dual-Engine Motion & Contact Physics Simulation**: Combines **Rapier** rigid-body dynamics with **MuJoCo** conjugate gear, timing-belt, leadscrew, and universal-joint contact solvers, complete with servo/stepper actuators, magnetic grippers, and a keyframe timeline.
- **Interactive Voxel FEM Stress & Safety Factor Analysis**: Pick fixed supports and mechanical loads (point/face forces, pressure, torque, G-load gravity) directly on 3D surfaces to inspect von Mises stress, principal/shear stress, displacement clouds, and yield safety factors.
- **Offline Native C++ Parametric AI & Topological Geometry Verification**: Bundles a **5,799+ cross-domain mechanical part template vault** and drives native `llama-server` (Vulkan / AVX2 / DFlash2 acceleration with persistent KV prefix-slot caching) or any OpenAI-compatible endpoint. Every generated model undergoes closed-loop **Manifold compilation, bounding-box audit, floating-island detection, and Euler-genus through-hole verification**.
- **Adaptive Bilingual UI (English & Simplified Chinese)**: Automatically adapts to your operating system or browser language on startup, with instant zero-reload switching in the top bar, `Language (L)` menu, or `About AISCAD` settings dialog.
- **Zero-Port Portable Security & Reliability**: No installation or admin privileges required; automatically associates `.scad` and `.scadz` files on launch; zero open localhost TCP ports; zero-Base64 binary streaming up to 256 MB; SHA-256 deduplicated crash autosave; and a 30-second UI heartbeat watchdog.
- **Comprehensive 3D & 2D CAD Exports**: Export `.scadz`, `.scad`, `.stl` (Binary & ASCII), `.3mf`, `.glb`, `.gltf`, `.usdz`, `.obj`, `.ply`, `.off`, `.amf`, `.wrl`, `.dxf`, `.svg`, `.csg`, and viewport `.png` snapshots.

---

## Screenshot Gallery

### 1. 4-DOF Robotic Arm Parametric Assembly Workspace (Chinese UI)
![4-DOF MG996R Robotic Arm Assembly in AISCAD](./docs/screenshots/01-studio-hero-zh.png)

### 2. Automatic SCAD ⇄ SCADZ Multi-Part Decomposer & Live Axial Exploded View
![SCAD to SCADZ Multi-Part Decomposer and Exploded View](./docs/screenshots/03-scad-decomposer-exploded.png)

### 3. 3-Axis Gantry Pick-and-Place Robotics Physics Simulation
![3-Axis Gantry Robot Motion and Physics Simulation](./docs/screenshots/04-physics-motion-sim.png)

### 4. Finite Element Stress Analysis & von Mises Cloud Visualization (FEM)
![Voxel FEM von Mises Stress Heatmap](./docs/screenshots/05-fem-stress-analysis.png)

### 5. Local C++ Parametric AI Modeling & 5,799+ Standard Part Code Vault
![Offline Local AI Parametric CAD Generator](./docs/screenshots/06-ai-parametric-modeling.png)

---

## Quick Start (Portable Green Packages)

Ready-to-run green portable executable archives are included directly in [`releases/`](./releases) (and ready for GitHub Releases):

| Portable Package | Target OS | Description |
|---|---|---|
| `releases/AISCAD_v0.3.0_Win10_Win11_Portable_Lite.zip` | Windows 10 (1809+) / Windows 11 x64 | **Recommended Standard Edition (~107 MB)**: Bundles native OpenSCAD Manifold engine, `BOSL2` & `MCAD` libraries, WebView2 loader, and native C++ `llama-server` AI runtime (offline GGUF weights can be downloaded on demand or paired with any remote OpenAI API). |
| `releases/AISCAD_v0.3.0_Win7_Compat_Portable_WASM.zip` | Windows 7 SP1 / 8.1 / Lightweight | **Ultra-Compact WASM Edition (~15 MB)**: Bundles WebAssembly OpenSCAD geometry engine and the complete 3D Studio & physics workspace. |

### Running AISCAD
1. Verify checksums against [`releases/SHA256SUMS.txt`](./releases/SHA256SUMS.txt) and extract the archive into any writable folder.
2. Double-click **`AISCAD.exe`** (automatically binds `.scad` and `.scadz` per-user file associations on startup without admin rights).
3. Useful CLI commands:
   ```powershell
   AISCAD --version                             # Print OpenSCAD / AISCAD version & hardware diagnostics (-v)
   AISCAD --help                                # Print full OpenSCAD-compatible CLI reference (-h)
   AISCAD --selftest                            # Run geometry engine & archive self-test
   AISCAD --safe-mode                           # Launch in Safe Mode (disables GPU probe & heavy workers)
   AISCAD model.scad                            # Auto split-import .scad (auto fallback to whole import on failure)
   AISCAD -o out.stl -D w=60 in.scad            # 100% direct OpenSCAD CLI compatibility (stdin/stdout, all flags)
   AISCAD --associate                           # Bind .scad / .scadz / .csg file associations
   AISCAD --shortcut                            # Create AISCAD Desktop shortcut
   ```

---

## Architecture

```text
AISCAD/
├── src/OpenScadGreen/       # .NET Framework 4.0 Desktop Host (zero-port WebView2 COM virtual host,
│                            # binary file stream sandbox, Win32 Job-governed OpenSCAD process pool,
│                            # and native C++ llama-server lifecycle & KV-slot manager)
├── studio/                  # React 18 + Three.js + Monaco + TypeScript 3D CAD Studio
│   └── src/cad/             # SCAD⇄SCADZ AST/CSG decomposer, Customizer, MuJoCo/Rapier physics,
│                            # voxel FEM solver, adaptive zh/en i18n engine, and AI geometry auditor
├── tests/                   # Tiered automated test runner (smoke / regression / stress) + 80-case AI eval
├── docs/                    # Format specs, design docs, QA benchmarks & Retina UI screenshots
├── releases/                # Pre-built green portable executable .zip packages & SHA-256 manifest
├── build.ps1                # One-command frontend build, C# compile, test gate & portable packager
└── LICENSE                  # MIT + NO CLAUDE License (MITNC-1.0)
```

---

## Building & Testing from Source

### Prerequisites
- **OS**: Windows 10 (1809+) or Windows 11 x64
- **Frontend**: Node.js 20+ and npm
- **Desktop Host**: Built-in Windows `.NET Framework 4.0` compiler (`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` — ships with Windows, no heavy IDE required)
- **Packaging & Tests**: Python 3.10+

### Build Commands
```powershell
# 1. Install Studio dependencies and build production frontend (enforces <= 700 KiB main bundle budget)
cd studio
npm install
npm run build
cd ..

# 2. Compile native C# Desktop Host (AISCAD.exe)
.\build-net4.ps1

# 3. Run full end-to-end build, automated test gate, and portable package generation
.\build.ps1 -TestTier smoke -Variant All
```

See [BUILD.md](./BUILD.md) for detailed build options and [TESTING.md](./TESTING.md) for the tiered regression & 80-case held-out AI geometry benchmark documentation.

---

## License & Third-Party Notices

- **MIT + NO CLAUDE License (MITNC-1.0)**: All original AISCAD source code in this repository (`src/OpenScadGreen/` C# desktop host, `studio/` TypeScript frontend, `.scadz` archive & AST/CSG decomposer, AI modeling spec synthesizer & Euler-genus topological auditor, and build/test tooling) is licensed under the **[MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE)** (SPDX: `LicenseRef-MITNC-1.0`).
- **Third-Party Open-Source Components**: Pre-built portable archives in `releases/` bundle unmodified standalone third-party runtime binaries and CAD libraries—including [OpenSCAD](https://openscad.org/) (`GPL-2.0-or-later`, invoked out-of-process as a separate CLI executable), [llama.cpp](https://github.com/ggml-org/llama.cpp) (`MIT`), [MuJoCo](https://mujoco.org/) (`Apache-2.0`), [Three.js](https://threejs.org/) (`MIT`), [BOSL2](https://github.com/BelfrySCAD/BOSL2) (`BSD-2-Clause`), and [MCAD](https://github.com/openscad/MCAD) (`LGPL-2.1`). Each third-party component remains governed by its respective license; see [THIRD_PARTY_NOTICES.txt](./THIRD_PARTY_NOTICES.txt) and [`licenses/`](./licenses) for complete license texts and upstream source links.
