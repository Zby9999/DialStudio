# Export a .blend to glTF for the web viewer.
# usage: blender -b file.blend --python-exit-code 1 -P export_gltf.py -- file.blend out.glb

import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
out_path = argv[1] if len(argv) > 1 else "/tmp/export.glb"

# Skip the default cube/camera/light block when the file itself is empty.
bpy.ops.object.select_all(action="SELECT")

kwargs = {
    "filepath": out_path,
    "export_format": "GLB",
    "export_yup": True,
    "export_apply": True,
    "use_selection": False,
    "export_draco_mesh_compression_enable": False,  # compression happens in the CLI step
}

# 5.x renamed a few switches; only pass what this build accepts.
props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
kwargs = {key: value for key, value in kwargs.items() if key in props}

bpy.ops.export_scene.gltf(**kwargs)
print(f"EXPORTED={out_path}")
