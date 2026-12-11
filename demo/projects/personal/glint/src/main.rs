mod bvh;
mod camera;
mod scene;

fn main() {
    let scene = scene::load("scenes/sponza.toml").expect("scene");
    let bvh = bvh::Bvh::build(&scene.triangles);
    let image = camera::render(&scene, &bvh, 1920, 1080, 64);
    image.save("out/sponza.png").expect("save");
}
