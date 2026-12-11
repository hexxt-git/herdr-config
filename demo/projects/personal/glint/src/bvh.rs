use glam::Vec3;

pub struct Node {
    pub min: Vec3,
    pub max: Vec3,
    pub left: u32,
    pub count: u32,
}

pub struct Bvh {
    pub nodes: Vec<Node>,
    pub order: Vec<u32>,
}

impl Bvh {
    pub fn build(triangles: &[[Vec3; 3]]) -> Self {
        let mut order: Vec<u32> = (0..triangles.len() as u32).collect();
        let mut nodes = Vec::with_capacity(triangles.len() * 2);
        split(triangles, &mut order, &mut nodes, 0, triangles.len());
        Bvh { nodes, order }
    }
}

fn split(triangles: &[[Vec3; 3]], order: &mut [u32], nodes: &mut Vec<Node>, start: usize, end: usize) -> u32 {
    let (min, max) = bounds(triangles, &order[start..end]);
    let index = nodes.len() as u32;
    nodes.push(Node { min, max, left: start as u32, count: (end - start) as u32 });
    index
}

fn bounds(triangles: &[[Vec3; 3]], ids: &[u32]) -> (Vec3, Vec3) {
    ids.iter().flat_map(|&i| triangles[i as usize]).fold((Vec3::MAX, Vec3::MIN), |(lo, hi), p| (lo.min(p), hi.max(p)))
}
