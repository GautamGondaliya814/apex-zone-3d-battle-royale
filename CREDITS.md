# Third-Party Asset Credits

## 3D Weapon Models
The 3D weapon models in `public/models/weapons/` (`assault-rifle.glb`, `sniper-rifle.glb`, `pump-shotgun.glb`, `submachine-gun.glb`, `pistol.glb`, `revolver.glb`, `hand-grenade.glb`, `combat-knife.glb`, `rocket-launcher.glb`) are created by **Vinish Kapoor (Vinish.Dev)** and licensed under **Creative Commons Attribution 4.0 International (CC BY 4.0)**:

- Source: https://vinish.dev/free-3d-models/weapons
- License: https://creativecommons.org/licenses/by/4.0/
- Modifications: Scaled, rotated to match game coordinates (`-Z` forward), material variants applied per weapon ID, and paired with dynamic 3D attachments and articulated reload/recoil animation hooks.

## 3D Human Characters & Motion-Captured Animations
The human character meshes (`public/models/rpm_male.glb`, `public/models/rpm_female.glb`) and locomotion animation clips (`public/animations/rpm/*.glb`) are from the open-source **Ready Player Me Animation Library**:

- Source: https://github.com/readyplayerme/animation-library
- Modifications: Horizontal root motion stripped (`Hips.position` X/Z zeroed) and paired with analytical 2-bone arm IK and procedural combat/action layers.

## 3D Environment Assets, PBR Textures & HDRI Sky (CC0 Public Domain)
All environment PBR texture sets, HDRI lighting, and prop GLTF models in `public/textures/pbr/`, `public/env/`, and `public/models/env/` are from **Poly Haven**, released under **Creative Commons Zero (CC0 1.0 Universal)**:

- Source: https://polyhaven.com/
- License: https://creativecommons.org/publicdomain/zero/1.0/
- **HDRI Sky (`public/env/sky_day_1k.hdr`):** `kloofendal_48d_partly_cloudy_puresky` (1K)
- **PBR Texture Sets (`public/textures/pbr/`, 1K JPG Diffuse + Normal GL + Roughness):** `aerial_grass_rock`, `red_brick`, `concrete_wall_003`, `plastered_wall_02`, `oak_wood_planks`, `clay_roof_tiles_02`, `corrugated_iron_02`, `asphalt_02`, `bark_brown_02`, `rock_05`
- **GLTF 3D Models (`public/models/env/`, 1K):** `barrel_03`, `wooden_crate_02`, `wooden_table_02`, `dining_table`, `vintage_day_bed`, `plastic_monobloc_chair_01`, `shrub_sorrel_01`, `fern_02`, `moon_rock_02`

