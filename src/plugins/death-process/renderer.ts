import {createBeatTracker,createKickPulse} from './audio.js';
import type {RenderServices,Analysis} from '../types.js';
type SpectrumData={frames:number;fps:number;bands:number;displaySamples:Uint8Array};
type Flight={distanceAt(time:number):number;timeAt(distance:number):number};
type TerrainView={columns:number;rows:number;density:number;spacing:number;focal:number;altitude:number;yawCos:number;yawSin:number;pitchCos:number;pitchSin:number;bankCos:number;bankSin:number};
export function createDeathRenderer(services:RenderServices){
const {gl,$,settings}=services;
const controls=new Proxy({} as Record<string,ReturnType<typeof $>>,{get:(_target,id:string)=>$('dp-'+id)});
const vertexSource = `#version 300 es
layout(location=0) in vec4 endpoints;
layout(location=1) in float intensity;
uniform vec2 resolution;
out vec2 local;
flat out float segmentLength;
flat out float brightness;
const vec2 corners[6] = vec2[6](
    vec2(0,-1), vec2(1,-1), vec2(0,1),
    vec2(0,1), vec2(1,-1), vec2(1,1)
);
void main() {
    vec2 edge = endpoints.zw - endpoints.xy;
    segmentLength = max(length(edge), 0.001);
    vec2 axis = edge / segmentLength;
    vec2 normal = vec2(-axis.y, axis.x);
    vec2 corner = corners[gl_VertexID];
    local = vec2(mix(-8.0, segmentLength + 8.0, corner.x), 8.0 * corner.y);
    vec2 pixel = endpoints.xy + axis * local.x + normal * local.y;
    gl_Position = vec4(pixel * 2.0 / resolution, 0, 1);
    brightness = intensity;
}`;
const fragmentSource = `#version 300 es
precision highp float;
in vec2 local;
flat in float segmentLength;
flat in float brightness;
uniform float time;
uniform bool laserMode;
uniform bool terrainMode;
uniform float terrainGlow;
uniform vec2 resolution;
uniform bool laserGlow;
out vec4 color;
void main() {
    float d = length(vec2(local.x - clamp(local.x, 0.0, segmentLength), local.y));
    float core = exp(-2.4 * d * d);
    float halo = exp(-0.13 * d * d);
    float spill = exp(-0.035 * d * d);
    // Taper the cap emission to keep closely spaced stitches from flaring.
    float cap = local.x < 0.0 || local.x > segmentLength ? 0.48 : 1.0;
    if (terrainMode) {
        vec2 screen = gl_FragCoord.xy / resolution;
        float phase = 0.5 + 0.5 * sin(4.5 * screen.x + 5.4 * screen.y - time * 0.56);
        vec3 tint = mix(vec3(0.24, 0.13, 1.0), vec3(0.04, 0.96, 0.81), phase);
        vec3 light = mix(tint, vec3(0.69, 0.94, 1.0), 0.32) * core * 0.86
                   + tint * (0.17 * halo + 0.041 * spill);
        color = vec4(light * brightness * cap * terrainGlow, 1.0);
        return;
    }
    if (laserMode) {
        float tintPhase = 0.5 + 0.5 * sin(time * 0.24 - 0.8);
        vec3 tint = mix(vec3(1.0, 0.11, 0.10), vec3(0.94, 0.07, 0.35), tintPhase);
        vec3 laser = mix(tint, vec3(1.0, 0.44, 0.52), 0.12) * core;
        if (laserGlow) laser += tint * (0.40 * halo + 0.12 * spill);
        color = vec4(laser * brightness * cap, 1.0);
        return;
    }
    float warm = 0.5 + 0.5 * sin(time * 0.23);
    float violet = 0.5 + 0.5 * sin(time * 0.17 - 1.9);
    vec3 tint = mix(vec3(1.0, 0.044, 0.09), vec3(1.0, 0.24, 0.07), warm * warm);
    tint = mix(tint, vec3(0.95, 0.08, 0.56), violet * violet * 0.85);
    vec3 light = mix(tint, vec3(1.0, 0.52, 0.62), 0.23) * core * 0.67
               + tint * halo * 0.23 + tint * spill * 0.0675;
    color = vec4(light * brightness * cap, 1.0);
}`;

const surfaceVertex = `#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec3 normal;
uniform vec2 resolution;
uniform float meshScale;
uniform int sampleCount;
uniform int ringCount;
out vec3 viewPosition;
out vec3 viewNormal;
out vec3 surfaceCoordinates;
void main() {
    float w = (3.4 - point.z) / 3.4;
    gl_Position = vec4(point.xy * (2.0 * w) / resolution, 1.1 * w - 1.1, w);
    viewPosition = vec3(point.xy * w / meshScale, point.z);
    viewNormal = normal;
    float angle = 6.283185307 * float(gl_VertexID % sampleCount) / float(sampleCount);
    float radial = float(gl_VertexID / sampleCount) / float(ringCount - 1);
    surfaceCoordinates = vec3(cos(angle), sin(angle), radial);
}`;
const surfaceFragment = `#version 300 es
precision highp float;
in vec3 viewPosition;
in vec3 viewNormal;
in vec3 surfaceCoordinates;
uniform float time;
uniform float luminosity;
out vec4 color;

float trace(float value, float width, float antialias) {
    float distanceToLine = abs(fract(value + 0.5) - 0.5);
    return 1.0 - smoothstep(width, width + antialias, distanceToLine);
}

void main() {
    vec3 view = normalize(vec3(0.0, 0.0, 3.4) - viewPosition);
    vec3 normal = normalize(viewNormal);
    if (dot(normal, view) < 0.0) normal = -normal;
    float facing = clamp(dot(normal, view), 0.0, 1.0);
    float rim = pow(1.0 - facing, 2.3);
    vec3 light = normalize(vec3(-0.42, 0.58, 0.63));
    float diffuse = max(dot(normal, light), 0.0);
    float specular = pow(max(dot(normal, normalize(light + view)), 0.0), 30.0);
    float radial = surfaceCoordinates.z;
    float drift = 0.5 + 0.5 * sin(time * 0.19);
    float film = 0.5 + 0.5 * cos(10.0 * facing + 4.1 * radial - time * 0.48);
    vec3 cool = mix(vec3(0.09, 0.48, 1.0), vec3(0.11, 0.83, 0.91), drift);
    vec3 violet = mix(vec3(0.35, 0.12, 0.95), vec3(0.68, 0.37, 1.0), 1.0 - drift);
    vec3 tint = mix(cool, violet, film);
    vec3 ice = vec3(0.53, 0.82, 1.0);

    float dataBand = radial * 50.0;
    float ringTrace = trace(dataBand, 0.055, max(fwidth(dataBand), 0.01));
    ringTrace *= 1.0 - smoothstep(0.18, 0.56, fwidth(dataBand));
    float packets = 0.28 + 0.72 * smoothstep(0.32, 0.75,
        0.5 + 0.5 * cos(26.0 * surfaceCoordinates.x + 19.0 * surfaceCoordinates.y + radial * 18.0));
    float sweep = exp(-20.0 * abs(fract(radial - time * 0.16) - 0.5));
    vec3 shade = tint * (0.10 + 0.18 * diffuse + 0.28 * rim)
               + ice * (0.22 * specular + 0.10 * rim)
               + mix(tint, ice, 0.48) * ringTrace * packets * (0.048 + 0.13 * sweep);
    vec3 background = vec3(0.012, 0.002, 0.006);
    color = vec4(shade * luminosity + background * (1.0 - clamp(luminosity, 0.0, 1.0)), 1.0);
}`;

const polytopeFaceVertex = `#version 300 es
layout(location=0) in vec4 point;
uniform vec2 resolution;
uniform float projectionScale;
out vec3 viewPosition;
out float opacity;
void main() {
    float depth = 5.8 - point.z;
    gl_Position = vec4(point.xy * (2.0 * depth) / resolution, 0.0, depth);
    viewPosition = vec3(point.xy * depth / projectionScale, point.z);
    opacity = point.w;
}`;
const polytopeFaceFragment = `#version 300 es
precision highp float;
in vec3 viewPosition;
in float opacity;
uniform float time;
out vec4 color;
void main() {
    vec3 normal = normalize(cross(dFdx(viewPosition), dFdy(viewPosition)));
    float light = abs(dot(normal, normalize(vec3(-0.44, 0.65, 0.62))));
    float grazing = pow(1.0 - abs(normal.z), 1.8);
    float film = 0.5 + 0.5 * cos(6.0 * light + viewPosition.z * 0.7 - time * 0.39);
    vec3 tint = mix(vec3(0.19, 0.07, 0.42), vec3(0.58, 0.12, 0.27), film);
    vec3 lit = tint * (0.45 + 0.55 * light) + vec3(0.13, 0.22, 0.42) * grazing;
    color = vec4(lit, opacity * (0.65 + 0.35 * grazing));
}`;

const terrainSurfaceVertex = `#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in float buildingKey;
uniform vec2 resolution;
uniform vec2 yaw;
uniform vec2 pitch;
uniform vec2 roll;
uniform float footprint;
uniform float meshDensity;
uniform float focal;
uniform float altitude;
uniform bool towers;
out vec2 faceUV;
out vec3 surfacePoint;
out float cameraDepth;
flat out int faceKind;
flat out float windowSeed;
flat out int buildingLit;
flat out float buildingBias;
flat out vec2 windowGrid;
const vec3 corners[8] = vec3[8](
    vec3(-0.5,0,-0.5), vec3(0.5,0,-0.5), vec3(-0.5,1,-0.5), vec3(0.5,1,-0.5),
    vec3(-0.5,0,0.5), vec3(0.5,0,0.5), vec3(-0.5,1,0.5), vec3(0.5,1,0.5)
);
const ivec4 faces[5] = ivec4[5](
    ivec4(0,1,2,3), ivec4(5,4,7,6), ivec4(4,0,6,2),
    ivec4(1,5,3,7), ivec4(2,3,6,7)
);
const int triangles[6] = int[6](0,1,2,2,1,3);
void main() {
    surfacePoint = point;
    faceUV = vec2(0.5);
    faceKind = 0;
    windowSeed = 0.0;
    buildingLit = 0;
    buildingBias = 0.0;
    windowGrid = vec2(1.0);
    if (towers) {
        bool slanted = mod(buildingKey, 20.0) == 0.0;
        float slopeSign = mod(floor(buildingKey / 20.0), 2.0) == 0.0 ? 1.0 : -1.0;
        float height = max(point.y, 0.025);
        float rise = slanted ? min(height * 0.34, footprint * 0.85) : 0.0;
        int face = gl_VertexID / 6;
        int corner = triangles[gl_VertexID % 6];
        vec3 unit = corners[faces[face][corner]];
        faceUV = vec2(float(corner & 1), float(corner >> 1));
        faceKind = face == 4 ? 1 : 0;
        float elevation = unit.y * (height - rise * (0.5 + unit.x * slopeSign));
        windowSeed = buildingKey + float(face) * 41.0;
        uint lightKey = uint(buildingKey) ^ 0x9e3779b9u;
        lightKey = (lightKey ^ (lightKey >> 16)) * 0x7feb352du;
        lightKey = (lightKey ^ (lightKey >> 15)) * 0x846ca68bu;
        lightKey ^= lightKey >> 16;
        buildingLit = lightKey % 10u < 3u ? 1 : 0;
        buildingBias = float((lightKey >> 8) & 65535u) / 65535.0;
        float facadeDensity = pow(meshDensity, 0.66);
        windowGrid = vec2(clamp(floor(4.0 * facadeDensity), 2.0, 12.0),
                          clamp(floor((height - rise) / 0.16 * facadeDensity), 1.0, 76.0));
        surfacePoint = vec3(point.x + unit.x * footprint, elevation, point.z + unit.z * footprint);
    }
    float x = surfacePoint.x * yaw.x - surfacePoint.z * yaw.y;
    float z = surfacePoint.x * yaw.y + surfacePoint.z * yaw.x;
    float y = surfacePoint.y - altitude;
    float cameraY = y * pitch.x + z * pitch.y;
    cameraDepth = -y * pitch.y + z * pitch.x;
    vec2 projected = vec2(x * focal, cameraY * focal - resolution.y * 0.055 * cameraDepth);
    projected = vec2(projected.x * roll.x - projected.y * roll.y,
                     projected.x * roll.y + projected.y * roll.x);
    // Perspective depth with near and far planes at 0.25 and 70.
    gl_Position = vec4(projected * 2.0 / resolution, cameraDepth * 1.00716846 - 0.50179211, cameraDepth);
}`;
const terrainSurfaceFragment = `#version 300 es
precision highp float;
precision highp int;
in vec2 faceUV;
in vec3 surfacePoint;
in float cameraDepth;
flat in int faceKind;
flat in float windowSeed;
flat in int buildingLit;
flat in float buildingBias;
flat in vec2 windowGrid;
uniform bool towers;
uniform bool shaded;
uniform float beatGlow;
uniform float windowDensity;
out vec4 color;
float windowRandom(vec2 cell, float seed) {
    vec3 p = fract(vec3(cell, seed) * vec3(0.1031, 0.11369, 0.13787));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
}

void main() {
    vec3 normal = normalize(cross(dFdx(surfacePoint), dFdy(surfacePoint)));
    float light = abs(dot(normal, normalize(vec3(-0.36, 0.87, 0.31))));
    float fog = exp(-cameraDepth * 0.038);
    float elevation = smoothstep(0.0, 3.8, surfacePoint.y);
    vec3 tint = mix(vec3(0.29, 0.15, 0.72), vec3(0.05, 0.84, 0.72), elevation);
    vec3 fill = tint * (0.07 + 0.26 * light) * fog;
    if (towers) {
        vec2 border = min(faceUV, 1.0 - faceUV) / max(fwidth(faceUV), vec2(0.001));
        float outline = 1.0 - smoothstep(0.35, 1.45, min(border.x, border.y));
        float window = 0.0;
        float diffusion = 0.0;
        if (windowDensity > 0.0 && faceKind == 0 && buildingLit != 0) {
            float densityBias = windowDensity * smoothstep(0.0, 0.45, windowDensity);
            float occupancy = pow(densityBias, 0.68) * mix(0.045, 0.97, pow(buildingBias, 1.55));
            float direction = windowRandom(vec2(13.0, 29.0), windowSeed) < 0.5 ? -1.0 : 1.0;
            float angle = direction * (0.26 + 0.51 * windowRandom(vec2(7.0, 17.0), windowSeed));
            float c = cos(angle), s = sin(angle);
            mat2 rotation = mat2(c, s, -s, c);
            vec2 phase = 4.0 * vec2(windowRandom(vec2(43.0, 31.0), windowSeed),
                                    windowRandom(vec2(11.0, 59.0), windowSeed));
            vec2 grid = rotation * (faceUV * windowGrid) + phase;
            vec2 dx = dFdx(grid), dy = dFdy(grid);
            vec2 extent = max(abs(dx) + abs(dy), vec2(0.001));
            float determinant = dx.x * dy.y - dx.y * dy.x;
            vec2 cellHere = floor(grid);
            for (int y = -1; y <= 1; y++) {
                for (int x = -1; x <= 1; x++) {
                    vec2 cell = cellHere + vec2(float(x), float(y));
                    if (windowRandom(cell, windowSeed) >= occupancy) continue;

                    // Pull pairs together, then vary each point within its cell.
                    vec2 pair = floor(cell * 0.5);
                    vec2 towardPair = 1.0 - 2.0 * mod(cell, 2.0);
                    float cluster = 0.12 + 0.22 * windowRandom(pair, windowSeed + 23.0);
                    vec2 jitter = vec2(windowRandom(cell, windowSeed + 67.0),
                                       windowRandom(cell, windowSeed + 109.0)) - 0.5;
                    vec2 center = cell + clamp(0.5 + cluster * towardPair + 0.74 * jitter, 0.04, 0.96);
                    vec2 paneUV = (transpose(rotation) * (center - phase)) / windowGrid;
                    if (any(lessThan(paneUV, vec2(0.045))) || any(greaterThan(paneUV, vec2(0.955)))) continue;
                    vec2 delta = grid - center;
                    if (any(greaterThan(abs(delta), 7.0 * extent))) continue;
                    vec2 offset = delta / extent;
                    if (abs(determinant) > 0.000001) {
                        offset = vec2(dy.y * delta.x - dy.x * delta.y,
                                     dx.x * delta.y - dx.y * delta.x) / determinant;
                    }
                    float radiusSquared = dot(offset, offset);
                    window = max(window, 12.0 * exp(-7.5 * radiusSquared));
                    diffusion += (1.55 * exp(-0.42 * radiusSquared) + 0.48 * exp(-0.083 * radiusSquared));
                }
            }
        }
        if (!shaded && max(outline, window + diffusion) < 0.008) discard;
        fill = (shaded ? fill : vec3(0.0)) + tint * outline * fog * 0.68;
        fill += vec3(min(1.45, diffusion) * sqrt(fog));
        fill = mix(fill, vec3(1.0), clamp(window * sqrt(fog), 0.0, 1.0));
    }
    color = vec4(fill * beatGlow, 1.0);
}`;

const postVertex = `#version 300 es
out vec2 uv;
void main() {
    const vec2 vertices[3] = vec2[3](vec2(0,0), vec2(2,0), vec2(0,2));
    uv = vertices[gl_VertexID];
    gl_Position = vec4(uv * 2.0 - 1.0, 0, 1);
}`;
const dmgFragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D outlineMask;
uniform vec2 resolution;
uniform vec3 laserHead;
uniform float opacity;
uniform float kick;
uniform float noiseFrame;
out vec4 color;

float scanNoise(vec2 cell) {
    vec3 hash = fract(vec3(cell.xyx) * 0.1031);
    hash += dot(hash, hash.yzx + 33.33);
    return fract((hash.x + hash.y) * hash.z);
}

void main() {
    vec2 pixel = 1.0 / resolution;
    float core = texture(outlineMask, uv).a;
    float halo = 0.0;
    float diffusion = 0.0;
    for (int i = 0; i < 12; ++i) {
        float angle = 6.283185307 * float(i) / 12.0;
        vec2 direction = vec2(cos(angle), sin(angle)) * pixel;
        halo += texture(outlineMask, uv + direction * 2.1).a;
        halo += 0.75 * texture(outlineMask, uv + direction * 4.25).a;
        diffusion += texture(outlineMask, uv + direction * 7.5).a;
        diffusion += 0.60 * texture(outlineMask, uv + direction * 12.0).a;
    }
    vec3 laser = vec3(1.0, 0.16, 0.19) * core
               + vec3(1.0, 0.012, 0.024) * halo * 0.078
               + vec3(1.0, 0.003, 0.009) * diffusion * 0.034;
    vec2 headOffset = gl_FragCoord.xy - laserHead.xy;
    float headRange = dot(headOffset, headOffset);
    float hotPoint = exp(-0.37 * headRange);
    float flare = exp(-0.028 * headRange);
    laser += laserHead.z * (vec3(1.0, 0.81, 0.76) * hotPoint * 1.9
                          + vec3(1.0, 0.055, 0.065) * flare * 0.88);
    if (kick > 0.002) {
        float impact = smoothstep(0.002, 0.32, kick);
        impact = pow(impact, 0.45);
        vec2 position = gl_FragCoord.xy;
        float band = floor(position.y / 5.0);
        float stripe = scanNoise(vec2(band, noiseFrame));
        float grain = scanNoise(floor(position) + vec2(noiseFrame, -noiseFrame));
        float offset = (2.0 * stripe - 1.0) * mix(12.0, 105.0, impact);
        vec2 tear = vec2(offset * pixel.x, 0.0);
        float echo = texture(outlineMask, uv + tear).a;
        float returnEcho = texture(outlineMask, uv - tear * 0.63).a;
        float tearing = smoothstep(0.22, 0.78, stripe) * mix(0.45, 1.0, grain);
        vec3 flash = vec3(1.0, 0.91, 0.89) * (2.8 * core + 0.19 * halo + 0.045 * diffusion);
        vec3 scatter = tearing * (vec3(1.0, 0.20, 0.36) * echo * 2.2
                                + vec3(1.0, 0.055, 0.11) * returnEcho * 1.45);
        laser += impact * (flash + scatter);
    }
    color = vec4(laser * opacity, 1.0);
}`;

const postFragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D scene;
uniform vec2 resolution;
uniform float time;
uniform float seed;
uniform bool enabled;
out vec4 color;

float noise(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

void main() {
    if (!enabled) {
        color = texture(scene, uv);
        return;
    }

    vec2 pixel = uv * resolution;
    float tick = floor(time * 24.0) + seed;
    float windowIndex = floor(time / 2.4) + seed;
    float center = 0.46 + 1.45 * noise(vec2(windowIndex, 7.0));
    float width = 0.10 + 0.20 * noise(vec2(windowIndex, 19.0));
    float burst = 1.0 - smoothstep(width * 0.24, width, abs(mod(time, 2.4) - center));
    float row = floor((pixel.y + 13.0 * noise(vec2(tick, 2.0))) / 14.0);
    float tear = smoothstep(0.52, 0.90, noise(vec2(row, tick))) * burst;
    vec2 samplePixel = pixel;
    samplePixel.x += 65.0 * tear * (2.0 * noise(vec2(tick, row + 17.0)) - 1.0);

    vec2 block = floor(pixel / vec2(32.0, 11.0));
    float breakup = burst * smoothstep(0.84, 0.99, noise(block + vec2(tick, -tick * 0.31)));
    vec2 mosaic = (floor(samplePixel / 5.0) + 0.5) * 5.0;
    samplePixel = mix(samplePixel, mosaic, breakup);
    vec2 st = samplePixel / resolution;
    vec2 split = vec2(0.7 + 8.0 * burst + 5.0 * tear, 0.4 + 1.4 * tear) / resolution;
    vec3 image = vec3(texture(scene, st + split).r,
                      texture(scene, st).g,
                      texture(scene, st - split).b);
    float grain = noise(floor(pixel) + vec2(tick, tick * 0.79)) - 0.5;
    float rowNoise = noise(vec2(floor(pixel.y), tick));
    float dropout = burst * smoothstep(0.87, 0.99, rowNoise);
    image *= 1.0 - 0.48 * dropout - 0.26 * breakup;
    image += grain * (0.028 + 0.08 * burst);
    image += vec3(0.29, 0.44, 0.67) * breakup * (0.045 + 0.07 * rowNoise);
    color = vec4(max(image, vec3(0.0)), 1.0);
}`;

const spectrumFragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D bands;
uniform vec2 resolution;
uniform float songTime;
uniform float fraction;
uniform float gain;
uniform float glitch;
uniform float pulse;
uniform bool mirror;
out vec4 color;

float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

float readBand(float x, float age) {
    float y = (65.5 + fraction - age) / 67.0;
    return texture(bands, vec2((0.5 + x * 95.0) / 96.0, y)).r;
}

void main() {
    vec2 p = (uv - 0.5) / pulse + 0.5;
    float bass = readBand(0.12, 0.0);
    float high = readBand(0.78, 0.0);
    float tick = floor(songTime * 29.0);
    float row = floor(p.y * 51.0);
    float tear = glitch * smoothstep(0.77, 1.0, hash(vec2(row, tick))) * (0.18 + bass);
    p.x += tear * (hash(vec2(tick, row + 4.0)) - 0.5) * 0.16;

    float x = (p.x - 0.09) / 0.82;
    float edge = smoothstep(0.0, 0.045, x) * (1.0 - smoothstep(0.955, 1.0, x));
    float signedY = p.y - (mirror ? 0.51 : 0.25);
    float y = mirror ? abs(signedY) : signedY;
    float broken = step(0.91, hash(vec2(floor(x * 29.0), tick + row))) * tear;
    float jitter = 0.006 * glitch * high * (hash(vec2(floor(x * 96.0), tick)) - 0.5);
    float amplitude = min(1.0, readBand(x + jitter, 0.0) * gain);
    float height = amplitude * (mirror ? 0.35 : 0.56);
    float px = 1.0 / resolution.y;
    float d = abs(y - height);
    float line = exp(-d / max(1.6 * px, 0.0014)) * step(0.0, y);
    float glow = exp(-d * 64.0) * step(0.0, y);
    float bins = fract(x * 96.0);
    float teeth = (1.0 - smoothstep(0.10, 0.34, abs(bins - 0.5)));
    float bars = teeth * smoothstep(0.0, 0.014, y) * (1.0 - smoothstep(height, height + 0.006, y));
    float rung = abs(fract(y * 112.0) - 0.5);
    bars *= 0.3 + 0.7 * smoothstep(0.12, 0.37, rung);

    float history = 0.0;
    for (int echo = 1; echo <= 11; ++echo) {
        float age = float(echo);
        float offset = age * 0.018;
        float oldHeight = min(1.0, readBand(x + age * 0.003, age * 5.0) * gain)
                        * (mirror ? 0.30 : 0.47);
        float trace = abs(y - offset - oldHeight);
        history = max(history, exp(-trace * 420.0) * (1.0 - age / 12.0));
    }

    vec3 violet = vec3(0.54, 0.09, 1.0);
    vec3 cyan = vec3(0.06, 0.86, 1.0);
    vec3 coral = vec3(1.0, 0.12, 0.35);
    vec3 tint = mix(coral, cyan, smoothstep(0.16, 0.82, x));
    float bandNoise = hash(floor(p * vec2(64.0, 98.0)) + vec2(tick, 13.0));
    float packets = step(0.984 - 0.03 * tear, bandNoise) * glitch;
    float stripe = 0.74 + 0.26 * cos(uv.y * resolution.y * 1.57);
    float baseline = exp(-abs(signedY) * 680.0) * (0.30 + 0.8 * bass);
    vec3 image = vec3(0.011, 0.005, 0.025)
               + edge * (violet * history * 0.62 + tint * bars * (0.22 + 0.58 * amplitude)
               + tint * glow * 0.38 + mix(tint, vec3(0.83, 0.95, 1.0), 0.63) * line * 0.77
               + cyan * baseline * 0.55);
    image *= 1.0 - 0.63 * broken;
    image += (violet + 0.35 * tint) * packets * (0.016 + (0.1 + high) * tear);
    image += (hash(floor(uv * resolution) + tick) - 0.5) * 0.015 * glitch;
    color = vec4(max(image * stripe, vec3(0.0)), 1.0);
}
`;

const TAU = 2 * Math.PI;
const luminosityHz = 0.1;
const minimumLuminosity = 0;
const maximumLuminosity = 2.8;
const beatsPerChange = 8;
const defaultFoldLevel = 3;
const maximumFoldLevel = 5;
const maximumArms = 24;
const secondsPerTurn = 12;
const secondsPerZoom = 14;
const minimumZoom = 0.84;
const maximumZoom = 3.36;
// Petal depth, radial twist, and fold height for each major silhouette.
const shapes = [
    [0.83, 0.48, 0.20],
    [1.29, -1.04, 0.94],
    [0.65, 1.30, -0.65],
    [1.42, -0.35, -0.91],
    [0.95, 0.96, 0.72],
    [1.16, -1.38, 0.31],
];
const samples = 288;
const rings = 13;
const terrainGridSize = 37;
const terrainSpan = 29.4;
const terrainNearDistance = 2.25;
const terrainDensityLimit = 4.8;
const maxTerrainGridSize = Math.round(terrainGridSize * terrainDensityLimit);
const maxTerrainPoints = maxTerrainGridSize ** 2;
const terrainPoints = new Float32Array(maxTerrainPoints * 3);
const terrainBuildingKeys = new Float32Array(maxTerrainPoints);
const terrainSliceTimes = new Float64Array(maxTerrainGridSize);
const positions = new Float32Array(Math.max(samples * rings, maxTerrainPoints) * 3);
const viewPoints = new Float32Array(positions.length);
const normals = new Float32Array(positions.length);
const maxTerrainEdges = 2 * maxTerrainGridSize * (maxTerrainGridSize - 1);
const segments = new Float32Array(Math.max(samples * (rings - 1), maxTerrainEdges) * 5);
const angles = Array.from({ length: samples }, (_, index) => TAU * index / samples);
let count = 0;
let pointerX = 0;
let pointerY = 0;
let lookX = 0;
let lookY = 0;

function petalCount(index:number) {
    const group = Math.sin(index * 81.492 + 2.18) * 4638.718;
    return 5 + index % 2 + 2 * Math.floor(3 * (group - Math.floor(group)));
}

function addSegment(from:number, to:number, weight:number) {
    let index = count++ * 5;
    segments[index++] = positions[from];
    segments[index++] = positions[from + 1];
    segments[index++] = positions[to];
    segments[index++] = positions[to + 1];
    const depth = (positions[from + 2] + positions[to + 2]) * 0.5;
    segments[index] = weight * Math.max(0.32, Math.min(1, 0.68 + depth * 0.22));
}

function updateNormals() {
    let centerX = 0, centerY = 0, centerZ = 0;
    for (let ring = 1; ring < rings; ring++) {
        const inner = (ring - 1) * samples;
        const outer = Math.min(rings - 1, ring + 1) * samples;
        for (let sample = 0; sample < samples; sample++) {
            const previous = (ring * samples + (sample + samples - 1) % samples) * 3;
            const next = (ring * samples + (sample + 1) % samples) * 3;
            const inside = (inner + sample) * 3;
            const outside = (outer + sample) * 3;
            const tx = viewPoints[next] - viewPoints[previous];
            const ty = viewPoints[next + 1] - viewPoints[previous + 1];
            const tz = viewPoints[next + 2] - viewPoints[previous + 2];
            const rx = viewPoints[outside] - viewPoints[inside];
            const ry = viewPoints[outside + 1] - viewPoints[inside + 1];
            const rz = viewPoints[outside + 2] - viewPoints[inside + 2];
            const nx = ry * tz - rz * ty;
            const ny = rz * tx - rx * tz;
            const nz = rx * ty - ry * tx;
            const length = Math.hypot(nx, ny, nz) || 1;
            const offset = (ring * samples + sample) * 3;
            normals[offset] = nx / length;
            normals[offset + 1] = ny / length;
            normals[offset + 2] = nz / length;
            if (ring === 1) {
                centerX += nx;
                centerY += ny;
                centerZ += nz;
            }
        }
    }
    const centerLength = Math.hypot(centerX, centerY, centerZ);
    for (let sample = 0; sample < samples; sample++) {
        normals[sample * 3] = centerLength ? centerX / centerLength : 0;
        normals[sample * 3 + 1] = centerLength ? centerY / centerLength : 0;
        normals[sample * 3 + 2] = centerLength ? centerZ / centerLength : 1;
    }
}

function buildMandala(time:number, beats:number, spinTime:number, scale:number, foldLevel:number, armCount:number|null) {
    const foldAmount = foldLevel / defaultFoldLevel;
    const detail = Math.min(1, foldAmount);
    const extraFolds = Math.max(0, foldLevel - defaultFoldLevel);
    count = 0;
    const change = beats / beatsPerChange;
    const index = Math.floor(change);
    const elapsed = (change - index) * beatsPerChange;
    const from = armCount ?? petalCount(Math.max(0, index - 1));
    const to = armCount ?? petalCount(index);
    const hasArms = to > 0;
    const angularDetail = hasArms ? detail : 0;
    const angularFolds = hasArms ? extraFolds : 0;
    const spikeWidth = Math.min(1, Math.max(0, (to - 10) / (maximumArms - 10)));
    const fraction = Math.min(1, elapsed / 0.62);
    const blend = fraction * fraction * (3 - 2 * fraction);
    const shock = index === 0 ? 0 : angularDetail * Math.sin(Math.PI * fraction) * (1 - 0.38 * fraction);
    const previous = shapes[Math.max(0, index - 1) % shapes.length];
    const next = shapes[index % shapes.length];
    const [petalDepth, twistDepth, foldHeight] = next.map((value, i) =>
        previous[i] + (value - previous[i]) * blend
    );
    const tilt = hasArms ? 0.43 + 0.29 * Math.sin(time * 0.39) + lookY * 0.38 + 0.24 * shock : 0;
    const yaw = hasArms ? 0.25 * Math.sin(time * 0.31) + lookX * 0.63 : 0;
    const cosTilt = Math.cos(tilt), sinTilt = Math.sin(tilt);
    const cosYaw = Math.cos(yaw), sinYaw = Math.sin(yaw);
    const roll = -TAU * (spinTime % secondsPerTurn) / secondsPerTurn;
    const cosRoll = Math.cos(roll), sinRoll = Math.sin(roll);

    for (let ring = 0; ring < rings; ring++) {
        const radial = ring / (rings - 1);
        const radius = radial;
        const twist = time * 0.085 + detail * (0.34 * Math.sin(time * 0.24 + radial * 3.7)
                    + 0.11 * Math.sin(time * 0.72 - radial * 7.1) + twistDepth * radial * radial);
        const petalPhase = time * 0.53 - detail * radial * 3.6;
        const fold = 0.68 + 0.30 * Math.sin(time * 0.50 - radial * 2.4);
        for (let sample = 0; sample < samples; sample++) {
            const theta = angles[sample];
            const oldAngle = from * theta + petalPhase;
            const newAngle = to * theta + petalPhase;
            const wave = hasArms ? Math.cos(oldAngle) * (1 - blend) + Math.cos(newAngle) * blend : 0;
            const spikes = 2 * Math.pow(0.5 + 0.5 * wave, 2.6) - 1;
            const outline = wave + (spikes - wave) * spikeWidth;
            const ridge = Math.sin(oldAngle) * (1 - blend) + Math.sin(newAngle) * blend;
            const finePhase = 0.92 * time + 8.5 * radial + 1.1 * wave;
            const fine = Math.cos(2 * oldAngle + finePhase) * (1 - blend)
                       + Math.cos(2 * newAngle + finePhase) * blend;
            const finer = Math.cos(4 * oldAngle - finePhase * 1.7) * (1 - blend)
                        + Math.cos(4 * newAngle - finePhase * 1.7) * blend;
            const tremor = Math.sin(3 * theta - 0.96 * time - 9.3 * radial);
            const ripple = shock * Math.sin(17 * theta + radial * 17 - elapsed * 19);
            const pleat = Math.sin(26 * theta + radial * 18 - time * 1.27 + 1.4 * wave);
            const microPleat = Math.cos(43 * theta - radial * 24 + time * 1.76);
            const scallop = radius * (1 + petalDepth * fold * (0.32 * outline + angularDetail * (0.10 * fine + 0.035 * finer))
                                        + radial * (angularDetail * 0.07 * tremor + 0.16 * ripple + 0.022 * angularFolds * pleat));
            const heading = theta + twist + radial * (angularDetail * (0.15 * ridge + 0.058 * fine + 0.035 * tremor)
                            + 0.025 * angularFolds * pleat);
            const x = Math.cos(heading) * scallop;
            const y = Math.sin(heading) * scallop;
            const z = detail * ((0.36 + 0.49 * foldHeight) * (1 - radial * radial)
                    + 0.16 * Math.sin(radial * 13 - time * 0.61))
                    + radius * (angularDetail * (0.38 * fold * wave + 0.13 * fine + 0.055 * finer + 0.09 * tremor)
                    + 0.34 * ripple + angularFolds * (0.11 * pleat + 0.065 * microPleat));
            const rotatedY = y * cosTilt - z * sinTilt;
            const tiltedZ = y * sinTilt + z * cosTilt;
            const rotatedX = x * cosYaw + tiltedZ * sinYaw;
            const depth = -x * sinYaw + tiltedZ * cosYaw;
            const perspective = 3.4 / (3.4 - depth);
            const offset = (ring * samples + sample) * 3;
            viewPoints[offset] = rotatedX * cosRoll - rotatedY * sinRoll;
            viewPoints[offset + 1] = rotatedX * sinRoll + rotatedY * cosRoll;
            viewPoints[offset + 2] = depth;
            positions[offset] = viewPoints[offset] * perspective * scale;
            positions[offset + 1] = viewPoints[offset + 1] * perspective * scale;
            positions[offset + 2] = depth;
        }
    }
    for (let ring = 1; ring < rings; ring++) {
        const base = ring * samples;
        const weight = ring === rings - 1 ? 1.18 : 0.63 + 0.16 * Math.cos(ring * 1.7 - time);
        for (let sample = 0; sample < samples; sample++) {
            const next = (sample + 1) % samples;
            addSegment((base + sample) * 3, (base + next) * 3, weight);
        }
    }
}

function makePolytope(name:string, vertices:number[][], edgeLengthSquared:number, weight:number) {
    const edges:number[][] = [];
    for (let a = 0; a < vertices.length; a++) {
        for (let b = a + 1; b < vertices.length; b++) {
            const distance = vertices[a].reduce((sum, value, i) => sum + (value - vertices[b][i]) ** 2, 0);
            if (Math.abs(distance - edgeLengthSquared) < 1e-6) edges.push([a * 3, b * 3]);
        }
    }
    const linked = vertices.map(() => new Set<number>());
    for (const [a, b] of edges) {
        linked[a / 3].add(b / 3);
        linked[b / 3].add(a / 3);
    }
    const faces:number[][] = [];
    for (let a = 0; a < vertices.length; a++) {
        const neighbors = [...linked[a]].filter(b => b > a).sort((b, c) => b - c);
        for (let i = 0; i < neighbors.length; i++) {
            const b = neighbors[i];
            for (const c of neighbors.slice(i + 1)) {
                if (linked[b].has(c)) {
                    faces.push([a * 3, b * 3, c * 3]);
                } else if (name === "Tesseract") {
                    // Each pair of incident tesseract edges determines a square.
                    const opposite = a ^ b ^ c;
                    if (opposite > a && linked[b].has(opposite) && linked[c].has(opposite)) {
                        faces.push([a * 3, b * 3, opposite * 3, c * 3]);
                    }
                }
            }
        }
    }
    return { name, vertices, edges, faces, weight };
}

const cell16:number[][] = [];
const cell24:number[][] = [];
for (let a = 0; a < 4; a++) {
    for (const sign of [-1, 1]) {
        const vertex = [0, 0, 0, 0];
        vertex[a] = sign * 1.55;
        cell16.push(vertex);
    }
    for (let b = a + 1; b < 4; b++) {
        for (const x of [-1.14, 1.14]) {
            for (const y of [-1.14, 1.14]) {
                const vertex = [0, 0, 0, 0];
                vertex[a] = x;
                vertex[b] = y;
                cell24.push(vertex);
            }
        }
    }
}
const polytopes = [
    makePolytope("Tesseract", Array.from({ length: 16 }, (_, id) =>
        Array.from({ length: 4 }, (_, axis) => id & (1 << axis) ? 1 : -1)), 4, 1.08),
    makePolytope("16-cell", cell16, 2 * 1.55 ** 2, 1.04),
    makePolytope("24-cell", cell24, 2 * 1.14 ** 2, 0.77),
];
const maxFaceTriangles = polytopes.reduce((total, shape) =>
    total + shape.faces.reduce((triangles, face) => triangles + face.length - 2, 0), 0);
const faceVertices = new Float32Array(maxFaceTriangles * 12);
const sortedFaces = new Float32Array(faceVertices.length);
const faceDepth = new Float32Array(maxFaceTriangles);
const faceOrder:number[] = [];
let faceCount = 0;

function appendFaces(shape:ReturnType<typeof makePolytope>, opacity:number) {
    for (const face of shape.faces) {
        const depth = face.reduce((total, vertex) => total + positions[vertex + 2], 0) / face.length;
        const a = face[0];
        for (let side = 1; side < face.length - 1; side++) {
            const b = face[side], c = face[side + 1];
            const area = (positions[b] - positions[a]) * (positions[c + 1] - positions[a + 1])
                       - (positions[b + 1] - positions[a + 1]) * (positions[c] - positions[a]);
            if (Math.abs(area) < 0.05) continue;
            faceDepth[faceCount] = depth;
            let offset = faceCount++ * 12;
            for (const vertex of [a, b, c]) {
                faceVertices[offset++] = positions[vertex];
                faceVertices[offset++] = positions[vertex + 1];
                faceVertices[offset++] = positions[vertex + 2];
                faceVertices[offset++] = opacity;
            }
        }
    }
}

function sortFaces() {
    faceOrder.length = faceCount;
    for (let i = 0; i < faceCount; i++) faceOrder[i] = i;
    faceOrder.sort((a, b) => faceDepth[a] - faceDepth[b]);
    for (let i = 0; i < faceCount; i++) {
        const from = faceOrder[i] * 12;
        sortedFaces.set(faceVertices.subarray(from, from + 12), i * 12);
    }
}

const polytopeMatches = polytopes.map(from => polytopes.map(to => from.vertices.map((vertex, sourceIndex) => {
    let nearest = to.vertices[0], best = Infinity;
    // Rotate the search order so equally close targets share the folds.
    for (let i = 0; i < to.vertices.length; i++) {
        const candidate = to.vertices[(i + sourceIndex * 5) % to.vertices.length];
        const distance = vertex.reduce((sum, value, axis) => sum + (value - candidate[axis]) ** 2, 0);
        if (distance < best - 1e-6) {
            nearest = candidate;
            best = distance;
        }
    }
    return nearest;
})));
const echoes = [
    { lag: 0.106, offset: 7.8, opacity: 0.11 },
    { lag: 0.067, offset: 5.4, opacity: 0.18 },
    { lag: 0.031, offset: 2.8, opacity: 0.30 },
];

// Composing plane rotations keeps the 4D transform orthogonal.
function polytopeRotation(angle:number, plane:string) {
    const rotations = [
        [0, plane === "xw" ? 3 : 1, angle],
        [1, 2, 0.57 * angle + 0.58 * Math.sin(0.38 * angle)],
        [2, 3, -0.36 * angle + 0.66 * Math.sin(0.23 * angle)],
        [0, 2, 0.21 * angle + 0.43 * Math.sin(0.71 * angle)],
    ];
    return rotations.map(([a, b, phase]) => [a, b, Math.cos(phase), Math.sin(phase)]);
}

function appendPolytope(shapeIndex:number, matchIndex:number, blend:number, angle:number, plane:string, distanceW:number, scale:number, opacity:number, offset:number, shade = false) {
    if (opacity <= 0) return;
    const shape = polytopes[shapeIndex];
    const matches = polytopeMatches[shapeIndex][matchIndex];
    const rotations = polytopeRotation(angle, plane);
    const rotated = [0, 0, 0, 0];
    const cosTilt = Math.cos(0.36), sinTilt = Math.sin(0.36);
    const cosYaw = Math.cos(0.45), sinYaw = Math.sin(0.45);
    for (let vertex = 0; vertex < shape.vertices.length; vertex++) {
        const initial = shape.vertices[vertex];
        const target = matches[vertex];
        for (let axis = 0; axis < 4; axis++) {
            rotated[axis] = initial[axis] + (target[axis] - initial[axis]) * blend;
        }
        for (const [a, b, c, s] of rotations) {
            const x = rotated[a], y = rotated[b];
            rotated[a] = c * x - s * y;
            rotated[b] = s * x + c * y;
        }
        const [turnedX, turnedY, z, turnedW] = rotated;
        const projection = (distanceW - 0.8) / (distanceW - turnedW);
        const cameraX = projection * (turnedX * cosYaw - z * sinYaw);
        const cameraZ = projection * (turnedX * sinYaw + z * cosYaw);
        const cameraY = projection * turnedY;
        const depth = cameraY * sinTilt + cameraZ * cosTilt;
        const perspective = scale / (5.8 - depth);
        const position = vertex * 3;
        positions[position] = cameraX * perspective + offset;
        positions[position + 1] = (cameraY * cosTilt - cameraZ * sinTilt) * perspective - 0.68 * offset;
        positions[position + 2] = depth;
    }
    if (shade) appendFaces(shape, opacity * (shape.name === "24-cell" ? 0.14 : 0.24));
    for (const [from, to] of shape.edges) {
        if (Math.hypot(positions[to] - positions[from], positions[to + 1] - positions[from + 1]) < 0.12) continue;
        addSegment(from, to, opacity * shape.weight);
    }
}

function buildHypercube(angle:number, time:number, plane:string, distanceW:number, scale:number, showEchoes:boolean, morph:boolean, speed:number, shade:boolean) {
    const cycle = morph ? time / 5.6 : 0;
    const phase = cycle % 1;
    const current = Math.floor(cycle) % polytopes.length;
    const next = (current + 1) % polytopes.length;
    const transition = Math.max(0, Math.min(1, (phase - 0.49) / 0.49));
    const blend = transition * transition * (3 - 2 * transition);
    count = 0;
    faceCount = 0;
    if (showEchoes) {
        for (const echo of echoes) {
            appendPolytope(current, next, blend, angle - echo.lag * speed, plane, distanceW, scale,
                echo.opacity * (1 - blend), echo.offset);
            appendPolytope(next, current, 1 - blend, angle - echo.lag * speed, plane, distanceW, scale,
                echo.opacity * blend, echo.offset);
        }
    }
    appendPolytope(current, next, blend, angle, plane, distanceW, scale, 1 - blend, 0, shade);
    appendPolytope(next, current, 1 - blend, angle, plane, distanceW, scale, blend, 0, shade);
    return blend > 0 && blend < 1 ? polytopes[current].name + " → " + polytopes[next].name
        : polytopes[blend === 1 ? next : current].name;
}

function terrainBand(source:SpectrumData, band:number, time:number) {
    const position = Math.max(0, Math.min(source.frames - 1, time * source.fps));
    const frame = Math.floor(position);
    const nextFrame = Math.min(source.frames - 1, frame + 1);
    band = Math.max(0, Math.min(source.bands - 1, band));
    const bin = Math.floor(band);
    const nextBin = Math.min(source.bands - 1, bin + 1);
    const offset = band - bin;
    const first = source.displaySamples[frame * source.bands + bin] * (1 - offset)
                + source.displaySamples[frame * source.bands + nextBin] * offset;
    const next = source.displaySamples[nextFrame * source.bands + bin] * (1 - offset)
               + source.displaySamples[nextFrame * source.bands + nextBin] * offset;
    return (first + (next - first) * (position - frame)) / 255;
}

function buildSpectrumTerrain(source:SpectrumData, time:number, width:number, height:number, relief:number, flight:Flight, density:number, smoothing:number, towers = false, direction = "present", resample = false, pulseScale = 1) {
    const columns = Math.round(terrainGridSize * density);
    const rows = columns;
    const spacing = terrainSpan / (columns - 1);
    const bandRadius = 1 + 5 * smoothing;
    const timeRadius = 0.025 + 0.14 * smoothing;
    const lateral = direction === "left" || direction === "right";
    const reversed = direction === "left" || direction === "history";
    const travel = flight.distanceAt(time);
    const motion = reversed ? -travel : travel;
    const firstSlice = Math.floor(motion / spacing);
    const sliceCount = lateral ? columns : rows;
    const firstRow = lateral ? 0 : firstSlice;
    for (let slice = 0; slice < sliceCount; slice++) {
        const world = (firstSlice + slice) * spacing;
        if (resample) {
            const position = Math.max(0, Math.min(1, (world - motion) / terrainSpan));
            const age = reversed ? position : 1 - position;
            terrainSliceTimes[slice] = Math.max(0, time - age * 2.45);
        } else {
            const distance = reversed ? -world : world - terrainSpan;
            terrainSliceTimes[slice] = Math.max(0, flight.timeAt(distance));
        }
    }
    const focal = Math.min(height * 0.78, width * 0.92);
    const climb = 0.5 - 0.5 * Math.cos(TAU * (time % 18) / 18);
    const altitude = 3.25 + 3.45 * climb;
    const yaw = 0.105 * Math.sin(TAU * time / 22) + 0.038 * Math.sin(TAU * time / 13);
    const yawCos = Math.cos(yaw), yawSin = Math.sin(yaw);
    const bank = (Math.PI / 6) * Math.sin(TAU * time / 28);
    const bankCos = Math.cos(bank), bankSin = Math.sin(bank);
    const cameraX = 1.15 * Math.sin(time * 0.24);
    count = 0;

    for (let row = 0; row < rows; row++) {
        const world = (firstRow + row) * spacing;
        const depth = terrainNearDistance + world - (lateral ? 0 : motion);
        for (let column = 0; column < columns; column++) {
            const u = column / (columns - 1);
            const frequency = lateral ? row / (rows - 1) : u;
            const band = frequency * (source.bands - 1);
            const slice = lateral ? column : row;
            const historyTime = terrainSliceTimes[slice];
            const worldX = lateral ? (firstSlice + column) * spacing - motion - terrainSpan * 0.5
                : (u - 0.5) * terrainSpan;
            let level = terrainBand(source, band, historyTime);
            if (smoothing > 0) {
                const neighbors = terrainBand(source, band - bandRadius, historyTime)
                    + terrainBand(source, band + bandRadius, historyTime)
                    + terrainBand(source, band, historyTime - timeRadius)
                    + terrainBand(source, band, historyTime + timeRadius);
                level += smoothing * (neighbors * 0.25 - level) * 0.84;
            }
            const contour = 0.66 + 0.34 * (0.5 + 0.5 * Math.cos((firstSlice + slice) * spacing * 0.68 + frequency * 23.0));
            const ridge = Math.max(0, level - 0.13) ** 1.55 * 6.5 * contour * relief * (resample ? pulseScale : 1);
            const cameraRelativeX = worldX - cameraX;
            const vertex = 3 * (row * columns + column);
            terrainPoints[vertex] = cameraRelativeX;
            terrainPoints[vertex + 1] = ridge;
            terrainPoints[vertex + 2] = depth;
            if (towers) {
                const across = lateral ? row : column;
                let key = Math.imul(firstSlice + slice, 0x45d9f3b) ^ Math.imul(across + 1, 0x27d4eb2d);
                key = Math.imul(key ^ (key >>> 16), 0x45d9f3b);
                terrainBuildingKeys[vertex / 3] = (key ^ (key >>> 16)) & 0xffff;
            }

        }
    }

    const pitch = 0.15 + 0.17 * climb;
    const pitchCos = Math.cos(pitch), pitchSin = Math.sin(pitch);
    const view = { columns, rows, density, spacing, focal, altitude, yawCos, yawSin, pitchCos, pitchSin, bankCos, bankSin };
    if (towers) return view;

    for (let vertex = 0; vertex < columns * rows * 3; vertex += 3) {
        const cameraX = terrainPoints[vertex];
        const ridge = terrainPoints[vertex + 1];
        const depth = terrainPoints[vertex + 2];
        const turnedX = cameraX * yawCos - depth * yawSin;
        const turnedDepth = cameraX * yawSin + depth * yawCos;
        const y = ridge - altitude;
        const cameraY = y * pitchCos + turnedDepth * pitchSin;
        const cameraDepth = y * -pitchSin + turnedDepth * pitchCos;
        const projection = focal / Math.max(0.25, cameraDepth);
        const x = turnedX * projection;
        const vertical = cameraY * projection - height * 0.055;
        positions[vertex] = x * bankCos - vertical * bankSin;
        positions[vertex + 1] = x * bankSin + vertical * bankCos;
        positions[vertex + 2] = cameraDepth > 0.25 ? 0 : -4;
    }

    function drawEdge(a:number, b:number, weight:number) {
        if (positions[a + 2] < 0 || positions[b + 2] < 0) return;
        const marginX = width * 0.5 + 12, marginY = height * 0.5 + 12;
        if (Math.min(positions[a], positions[b]) > marginX || Math.max(positions[a], positions[b]) < -marginX
            || Math.min(positions[a + 1], positions[b + 1]) > marginY
            || Math.max(positions[a + 1], positions[b + 1]) < -marginY) return;
        addSegment(a, b, weight);
    }

    for (let row = 0; row < rows; row++) {
        const fog = (1 - row / rows) ** 0.42;
        const transverse = (firstRow + row) % 4 === 0 ? 0.95 : 0.68;
        for (let column = 0; column < columns; column++) {
            const vertex = 3 * (row * columns + column);
            if (column + 1 < columns) drawEdge(vertex, vertex + 3, transverse * fog);
            if (row + 1 < rows) drawEdge(vertex, vertex + columns * 3, 0.56 * fog);
        }
    }
    return view;
}

function compile(gl:WebGL2RenderingContext, type:number, source:string) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader)??'Shader compilation failed');
    return shader;
}

function link(gl:WebGL2RenderingContext, vertex:string, fragment:string) {
    const program = gl.createProgram()!;
    const shaders = [compile(gl, gl.VERTEX_SHADER, vertex), compile(gl, gl.FRAGMENT_SHADER, fragment)];
    for (const shader of shaders) gl.attachShader(program, shader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program)??'Program linking failed');
    for (const shader of shaders) gl.deleteShader(shader);
    return program;
}

function createSpectrum(gl:WebGL2RenderingContext) {
    const rows = 67;
    const bandCount = 96;
    const history = new Uint8Array(bandCount * rows);
    const program = link(gl, postVertex, spectrumFragment);
    const vao = gl.createVertexArray();
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, bandCount, rows);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);

    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program, "bands"), 1);
    const uniforms = Object.fromEntries(
        ["resolution", "songTime", "fraction", "gain", "glitch", "pulse", "mirror"]
            .map(name => [name, gl.getUniformLocation(program, name)])
    );
    let previousFrame = -1;
    let previousSource:SpectrumData|null = null;

    return (source:SpectrumData, width:number, height:number, time:number, gain:number, glitch:number, pulse:number, mirror:boolean) => {
        const position = Math.min(source.frames - 1, Math.max(0, time * source.fps));
        const frame = Math.floor(position);
        if (source !== previousSource || frame !== previousFrame) {
            previousSource = source;
            previousFrame = frame;
            const first = frame - (rows - 2);
            const sourceStart = Math.max(0, first);
            const destination = (sourceStart - first) * source.bands;
            history.fill(0);
            history.set(source.displaySamples.subarray(sourceStart * source.bands,
                Math.min(source.frames, frame + 2) * source.bands), destination);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, source.bands, rows, gl.RED, gl.UNSIGNED_BYTE, history);
            gl.activeTexture(gl.TEXTURE0);
        }
        
        gl.viewport(0, 0, width, height);
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        gl.uniform2f(uniforms.resolution, width, height);
        gl.uniform1f(uniforms.songTime, time);
        gl.uniform1f(uniforms.fraction, position - frame);
        gl.uniform1f(uniforms.gain, gain);
        gl.uniform1f(uniforms.glitch, glitch);
        gl.uniform1f(uniforms.pulse, pulse);
        gl.uniform1i(uniforms.mirror, mirror ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
}

function createTerrainSurface(gl:WebGL2RenderingContext) {
    const program = link(gl, terrainSurfaceVertex, terrainSurfaceFragment);
    const uniforms = Object.fromEntries(
        ["resolution", "yaw", "pitch", "roll", "footprint", "meshDensity", "focal", "altitude", "towers", "shaded", "beatGlow", "windowDensity"]
            .map(name => [name, gl.getUniformLocation(program, name)])
    );
    const vao = gl.createVertexArray();
    const vertexBuffer = gl.createBuffer();
    const indexBuffer = gl.createBuffer();
    const keyBuffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, terrainPoints.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, keyBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, terrainBuildingKeys.byteLength, gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    let previousColumns = 0, previousRows = 0, indexCount = 0;

    return (view:TerrainView, width:number, height:number, towers:boolean, shaded:boolean, glow:number, windows:number) => {
        gl.disable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LESS);
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        gl.uniform2f(uniforms.resolution, width, height);
        gl.uniform2f(uniforms.yaw, view.yawCos, view.yawSin);
        gl.uniform2f(uniforms.pitch, view.pitchCos, view.pitchSin);
        gl.uniform2f(uniforms.roll, view.bankCos, view.bankSin);
        gl.uniform1f(uniforms.footprint, 0.70 * view.spacing);
        gl.uniform1f(uniforms.meshDensity, view.density);
        gl.uniform1f(uniforms.focal, view.focal);
        gl.uniform1f(uniforms.altitude, view.altitude);
        gl.uniform1i(uniforms.towers, Number(towers));
        gl.uniform1i(uniforms.shaded, Number(shaded));
        gl.uniform1f(uniforms.beatGlow, glow);
        gl.uniform1f(uniforms.windowDensity, windows);
        gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, terrainPoints.subarray(0, view.columns * view.rows * 3));
        gl.vertexAttribDivisor(0, towers ? 1 : 0);
        if (towers) {
            const instances = view.columns * view.rows;
            gl.enableVertexAttribArray(1);
            gl.bindBuffer(gl.ARRAY_BUFFER, keyBuffer);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, terrainBuildingKeys.subarray(0, instances));
            if (!shaded) {
                // Keep the nearest solid face in depth even when only its edges are visible.
                gl.colorMask(false, false, false, false);
                gl.uniform1i(uniforms.shaded, 1);
                gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, instances);
                gl.colorMask(true, true, true, true);
                gl.uniform1i(uniforms.shaded, 0);
                gl.depthFunc(gl.LEQUAL);
            }
            gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, instances);
            gl.depthFunc(gl.LESS);
        } else {
            gl.disableVertexAttribArray(1);
            if (previousColumns !== view.columns || previousRows !== view.rows) {
                previousColumns = view.columns;
                previousRows = view.rows;
                const indices = new Uint16Array((view.columns - 1) * (view.rows - 1) * 6);
                let index = 0;
                for (let row = 0; row < view.rows - 1; row++) {
                    for (let column = 0; column < view.columns - 1; column++) {
                        const a = row * view.columns + column;
                        indices.set([a, a + 1, a + view.columns, a + 1, a + view.columns + 1, a + view.columns], index);
                        index += 6;
                    }
                }
                gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
                indexCount = indices.length;
            }
            gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0);
        }
    };
}

    const surface = link(gl, surfaceVertex, surfaceFragment);
    const surfaceResolution = gl.getUniformLocation(surface, "resolution");
    const surfaceScale = gl.getUniformLocation(surface, "meshScale");
    const surfaceTime = gl.getUniformLocation(surface, "time");
    const surfaceLuminosity = gl.getUniformLocation(surface, "luminosity");
    gl.useProgram(surface);
    gl.uniform1i(gl.getUniformLocation(surface, "sampleCount"), samples);
    gl.uniform1i(gl.getUniformLocation(surface, "ringCount"), rings);
    const mesh = gl.createVertexArray();
    gl.bindVertexArray(mesh);
    const points = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, points);
    gl.bufferData(gl.ARRAY_BUFFER, positions.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    const normalBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, normals.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    const indices = new Uint16Array(samples * (3 + (rings - 2) * 6));
    let index = 0;
    for (let sample = 0; sample < samples; sample++) {
        indices.set([sample, samples + sample, samples + (sample + 1) % samples], index);
        index += 3;
    }
    for (let ring = 1; ring < rings - 1; ring++) {
        for (let sample = 0; sample < samples; sample++) {
            const a = ring * samples + sample;
            const b = ring * samples + (sample + 1) % samples;
            indices.set([a, a + samples, b, b, a + samples, b + samples], index);
            index += 6;
        }
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    const program = link(gl, vertexSource, fragmentSource);
    const wires = gl.createVertexArray();
    gl.bindVertexArray(wires);
    const resolution = gl.getUniformLocation(program, "resolution");
    const edgeTime = gl.getUniformLocation(program, "time");
    const laserMode = gl.getUniformLocation(program, "laserMode");
    const terrainMode = gl.getUniformLocation(program, "terrainMode");
    const terrainGlow = gl.getUniformLocation(program, "terrainGlow");
    const laserGlow = gl.getUniformLocation(program, "laserGlow");
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, segments.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 20, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 16);
    gl.vertexAttribDivisor(1, 1);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.clearColor(0.012, 0.002, 0.006, 1);

    const polytopeSurface = link(gl, polytopeFaceVertex, polytopeFaceFragment);
    const polytopeResolution = gl.getUniformLocation(polytopeSurface, "resolution");
    const polytopeScale = gl.getUniformLocation(polytopeSurface, "projectionScale");
    const polytopeTime = gl.getUniformLocation(polytopeSurface, "time");
    const polytopeMesh = gl.createVertexArray();
    const polytopeBuffer = gl.createBuffer();
    gl.bindVertexArray(polytopeMesh);
    gl.bindBuffer(gl.ARRAY_BUFFER, polytopeBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, sortedFaces.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);

    const post = link(gl, postVertex, postFragment);
    const postResolution = gl.getUniformLocation(post, "resolution");
    const postTime = gl.getUniformLocation(post, "time");
    const postEnabled = gl.getUniformLocation(post, "enabled");
    const screen = gl.createVertexArray();
    gl.useProgram(post);
    gl.uniform1i(gl.getUniformLocation(post, "scene"), 0);
    gl.uniform1f(gl.getUniformLocation(post, "seed"), 137.25);
    const framebuffer = gl.createFramebuffer();
    const sceneTexture = gl.createTexture();
    const sceneDepth = gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneTexture, 0);
    let targetWidth = 0, targetHeight = 0;
    const drawSpectrum=createSpectrum(gl),drawTerrainSurface=createTerrainSurface(gl);

let previousAnalysis:Analysis|null=null,spectrumData:SpectrumData|null=null;
let tracker:ReturnType<typeof createBeatTracker>|null=null,kickPulse:((time:number)=>number)|null=null;
function updateAnalysis(){
 const analysis=services.spectrum.getAnalysis();
 if(previousAnalysis===analysis)return;
 previousAnalysis=analysis;
 if(!analysis){spectrumData=null;tracker=null;kickPulse=null;return;}
 const low=services.spectrum.readLowEnd(analysis);tracker=createBeatTracker(low);kickPulse=createKickPulse(low);
 const displaySamples=new Uint8Array(analysis.samples.length);
 for(let band=0;band<analysis.bands;band++){
  const position=band/(analysis.bands-1),t=Math.max(0,Math.min(1,(position-.25)/.24));
  const gain=.56+.44*t*t*(3-2*t)+.28*Math.max(0,(position-.49)/.51);
  for(let index=band;index<displaySamples.length;index+=analysis.bands)displaySamples[index]=Math.min(255,Math.round(analysis.samples[index]*gain));
 }
 spectrumData={...analysis,displaySamples};
}
function render(mode:string,time:number,width:number,height:number){
 const output=gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer|null;
 updateAnalysis();
 gl.clearColor(.012,.002,.006,1);gl.depthMask(true);gl.colorMask(true,true,true,true);gl.blendFunc(gl.ONE,gl.ONE);
 const pulse=controls['beat-pulse'].checked?(kickPulse?.(time)??0):0;
 const pulseScale=1+(0.32/0.92)*pulse;
 const beats=controls['audio-sync'].checked&&tracker?tracker.beatAt(time):services.integrateControl('dp-beat-tempo',0,time)/60;
 const spinTime=services.integrateControl('dp-mandala-speed',0,time),foldLevel=Number(controls['fold-control'].value);
 const armCount=controls['auto-arms'].checked?null:Number(controls['arm-control'].value);
 const cubeAngle=services.integrateControl('dp-cube-speed',0,time)*TAU/(50/3),cubeMorphTime=time;
 const flightRate=6.1*Number(controls['terrain-speed'].value);
 const terrainFlight:Flight={distanceAt:t=>6.1*services.integrateControl('dp-terrain-speed',0,t),timeAt:distance=>{if(distance<=0)return distance/flightRate;let lo=0,hi=Math.max(time,distance/(6.1*.25));for(let i=0;i<36;i++){const mid=(lo+hi)/2;if(6.1*services.integrateControl('dp-terrain-speed',0,mid)<distance)lo=mid;else hi=mid;}return (lo+hi)/2;}};
 const beatPulseEnabled=controls['beat-pulse'].checked;
 const zoom=minimumZoom+(maximumZoom-minimumZoom)*(.5-.5*Math.cos(TAU*time/secondsPerZoom));
 const luminosity=controls['mandala-light'].checked?minimumLuminosity+(maximumLuminosity-minimumLuminosity)*(.5-.5*Math.cos(TAU*time*luminosityHz)):1;
 if(mode==='spectrum'){
  if(spectrumData)drawSpectrum(spectrumData,width,height,time,Number(controls['spectrum-gain'].value),Number(controls['spectrum-glitch'].value),pulseScale,controls['spectrum-mirror'].checked);
  else gl.clear(gl.COLOR_BUFFER_BIT);
  return;
 }
        const meshScale = Math.min(width, height) * 0.23 * zoom * 0.92 * pulseScale;
        const isMandala = mode === "mandala";
        const isTerrain = mode === "terrain";
        let cubeScale = 1;
        let terrainView:TerrainView|undefined;
        const terrainGeometry = controls["terrain-geometry"].value;
        const terrainTowers = isTerrain && terrainGeometry !== "mesh";
        const terrainWindows = terrainGeometry === "city" ? +controls["terrain-windows"].value : 0;
        const terrainShading = isTerrain && controls["terrain-surface"].checked;
        if (isMandala) {
            buildMandala(time, beats, spinTime, meshScale, foldLevel, armCount);
        } else if (isTerrain) {
            count = 0;
            if (spectrumData) terrainView = buildSpectrumTerrain(spectrumData, time, width, height,
                +controls["terrain-height"].value, terrainFlight,
                +controls["terrain-density"].value, +controls["terrain-smoothing"].value, terrainTowers,
                String(controls["terrain-direction"].value), beatPulseEnabled, pulseScale);
        } else {
            const zoomLfo = controls["cube-zoom"].checked ? 1 + 0.23 * Math.sin(TAU * (time % 11) / 11) : 1;
            cubeScale = Math.min(width, height) * 0.94 * pulseScale * +controls["cube-scale"].value * zoomLfo;
            const shape = buildHypercube(cubeAngle, cubeMorphTime, String(controls["cube-plane"].value),
                +controls["cube-perspective"].value, cubeScale,
                controls["cube-double"].checked, controls["cube-morph"].checked, +controls["cube-speed"].value, controls["cube-surface"].checked);

        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        if (width !== targetWidth || height !== targetHeight) {
            targetWidth = width;
            targetHeight = height;
            gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D, sceneTexture);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
            gl.bindRenderbuffer(gl.RENDERBUFFER, sceneDepth);
            gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
            gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, sceneDepth);
            const framebufferStatus = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
            if (framebufferStatus !== gl.FRAMEBUFFER_COMPLETE
                || gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT,
                    gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE) !== gl.RENDERBUFFER) {
                throw new Error("The rendering depth buffer could not be initialized.");
            }
        }
        gl.viewport(0, 0, width, height);
        gl.depthMask(true);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

        if (isMandala && controls["mandala-surface"].checked) {
            updateNormals();
            gl.disable(gl.BLEND);
            gl.enable(gl.DEPTH_TEST);
            gl.useProgram(surface);
            gl.bindVertexArray(mesh);
            gl.uniform2f(surfaceResolution, width, height);
            gl.uniform1f(surfaceScale, meshScale);
            gl.uniform1f(surfaceTime, time);
            gl.uniform1f(surfaceLuminosity, luminosity);
            gl.bindBuffer(gl.ARRAY_BUFFER, points);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, positions);
            gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, normals);
            gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
        }

        if (mode === "cube" && controls["cube-surface"].checked && faceCount > 0) {
            sortFaces();
            gl.disable(gl.DEPTH_TEST);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
            gl.useProgram(polytopeSurface);
            gl.bindVertexArray(polytopeMesh);
            gl.uniform2f(polytopeResolution, width, height);
            gl.uniform1f(polytopeScale, cubeScale);
            gl.uniform1f(polytopeTime, time);
            gl.bindBuffer(gl.ARRAY_BUFFER, polytopeBuffer);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, sortedFaces.subarray(0, faceCount * 12));
            gl.drawArrays(gl.TRIANGLES, 0, faceCount * 3);
            gl.blendFunc(gl.ONE, gl.ONE);
        }

        if (terrainView && (terrainTowers || terrainShading)) {
            drawTerrainSurface(terrainView, width, height, terrainTowers, terrainShading, 1 + 0.65 * pulse, terrainWindows);
        }
        gl.disable(gl.DEPTH_TEST);
        if (count && (!isMandala || controls["mandala-wire"].checked)) {
            gl.enable(gl.BLEND);
            gl.useProgram(program);
            gl.bindVertexArray(wires);
            gl.uniform2f(resolution, width, height);
            gl.uniform1f(edgeTime, isTerrain ? time : time);
            gl.uniform1i(terrainMode, isTerrain ? 1 : 0);
            gl.uniform1f(terrainGlow, 1 + 0.65 * pulse);
            gl.uniform1i(laserMode, mode === "cube" ? 1 : 0);
            gl.uniform1i(laserGlow, controls["cube-glow"].checked ? 1 : 0);
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, segments.subarray(0, count * 5));
            gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
        }

        gl.bindFramebuffer(gl.FRAMEBUFFER, output);
        gl.disable(gl.BLEND);
        gl.useProgram(post);
        gl.bindVertexArray(screen);
        gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D, sceneTexture);
        gl.uniform2f(postResolution, width, height);
        gl.uniform1f(postTime, isTerrain ? time : time);
        gl.uniform1i(postEnabled, controls[mode + "-glitch"].checked ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);


}
return {draw:render};
}
