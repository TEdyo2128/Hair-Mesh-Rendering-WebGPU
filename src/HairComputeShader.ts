export const computeShaderSource = /* wgsl */`
  struct HairParams {
    strand_count: u32,
    segment_count: u32,
    length: f32,
  }

  @group(0) @binding(0) var<uniform> params: HairParams;

  // 6 vértices do Prisma
  // 0-2: Base, 3-5: Topo
  @group(0) @binding(1) var<storage, read> guide_mesh: array<f32>;

  // onde da Write nos pontos dos fios gerados
  @group(0) @binding(2) var<storage, read_write> out_strands: array<vec4f>;

  // função hash para gerar numeros aleatorios baseados no id do fio
  fn hash(n: u32) -> f32 {
    var x = f32(n) * 0.1031;
    x = fract(x * 0.1031);
    x = x * (x + 33.33);
    x = x * (x + x);
    return fract(x);
  }

  @compute @workgroup_size(64)
  fn main(@builtin(global_invocation_id) id: vec3u) {
    let strand_index = id.x;

    if (strand_index >= params.strand_count) {
      return;
    }

    // Gera coordenadas aleatorias na base do prisma
    let r1 = hash(strand_index);
    let r2 = hash(strand_index * 7u + 13u);

    //distribui as coordenadas uniformemente
    let sqrt_r1 = sqrt(r1);
    let u = 1.0 - sqrt_r1;
    let v = sqrt_r1 * (1.0 - r2);
    let w = sqrt_r1 * r2;

    // Le os vertices do prisma
    // base
    let p0 = vec3f(guide_mesh[0], guide_mesh[1], guide_mesh[2]);
    let p1 = vec3f(guide_mesh[6], guide_mesh[7], guide_mesh[8]);
    let p2 = vec3f(guide_mesh[12], guide_mesh[13], guide_mesh[14]);

    // topo
    let p3 = vec3f(guide_mesh[18], guide_mesh[19], guide_mesh[20]);
    let p4 = vec3f(guide_mesh[24], guide_mesh[25], guide_mesh[26]);
    let p5 = vec3f(guide_mesh[30], guide_mesh[31], guide_mesh[32]);

    // Gera os segmentos do fio
    let total_segments = params.segment_count;

    for (var i = 0u; i < total_segments; i++) {
      let t = f32(i) / f32(total_segments - 1u); // [0, 1] [raiz, ponta]

      // Posição na base interpolada
      let base_pos = p0 * u * p1 * v * p2 * w;

      // Posição no topo interpolada
      let topo_pos = p3 * u * p4 * v * p5 * w;

      // Interpolação entre base e topo
      var final_pos = mix(base_pos, topo_pos, t);

      // TODO: fisica e styling completos do fio
      // por enquanto apenas algo simples para testar se funciona
      final_pos.x += sin(t * 10.0 + f32(strand_index)) * 0.1;

      // Write na saida
      let out_index = (strand_index * total_segments) + i;

      out_strands[out_index] = vec4f(final_pos, 1.0);
    }
  }
`