(() => {
    const controls = {
        angle: { label: "Light angle", min: -180, max: 180, value: -135, unit: "°" },
        light: { label: "Light intensity", min: 0, max: 100, value: 100, unit: "%" },
        refraction: { label: "Refraction", min: 0, max: 100, value: 100 },
        depth: { label: "Depth", min: 0, max: 100, value: 44 },
        dispersion: { label: "Dispersion", min: 0, max: 100, value: 46 },
        frost: { label: "Frost", min: 0, max: 100, value: 24 },
        splay: { label: "Splay", min: 0, max: 100, value: 20 },
    };

    const vertex = `
        attribute vec2 position;
        varying vec2 uv;
        void main() {
            uv = position * vec2(.5, -.5) + .5;
            gl_Position = vec4(position, 0., 1.);
        }`;

    const fragment = `
        precision mediump float;
        varying vec2 uv;
        uniform sampler2D backdrop;
        uniform vec2 viewSize;
        uniform vec4 rect;
        uniform vec4 radii;
        uniform float angle, light, refraction, depth, dispersion, frost, splay;

        float distanceToEdge(vec2 p) {
            float radius = p.y < 0.
                ? (p.x < 0. ? radii.x : radii.y)
                : (p.x < 0. ? radii.w : radii.z);
            vec2 q = abs(p) - rect.zw * .5 + radius;
            return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - radius;
        }

        vec3 sampleGlass(vec2 p) {
            vec2 spread = vec2(frost * 32.) / viewSize;
            vec3 color = texture2D(backdrop, p).rgb;
            if (frost <= 0.) return color;
            return color * .32 + (
                texture2D(backdrop, p + vec2(spread.x, 0.)).rgb +
                texture2D(backdrop, p - vec2(spread.x, 0.)).rgb +
                texture2D(backdrop, p + vec2(0., spread.y)).rgb +
                texture2D(backdrop, p - vec2(0., spread.y)).rgb
            ) * .17;
        }

        void main() {
            vec2 p = (uv - .5) * rect.zw;
            float edge = distanceToEdge(p);
            float coverage = 1. - smoothstep(-1., 0., edge);
            if (coverage <= 0.) {
                gl_FragColor = vec4(0.);
                return;
            }
            vec2 gradient = vec2(
                distanceToEdge(p + vec2(1., 0.)) - distanceToEdge(p - vec2(1., 0.)),
                distanceToEdge(p + vec2(0., 1.)) - distanceToEdge(p - vec2(0., 1.))
            );
            vec2 normal = gradient / max(length(gradient), .001);
            float shortSide = min(rect.z, rect.w);
            float bevelWidth = min(shortSide * mix(.32, .48, splay), 9. + depth * 46.);
            float across = clamp(-edge / bevelWidth, 0., 1.);
            float slope = (1. - smoothstep(0., 1., across)) * smoothstep(0., .12, across);
            vec4 transmission = vec4(0.);
            if (refraction > 0. && depth > 0. && slope > 0.) {
                vec2 tangent = vec2(-normal.y, normal.x);
                float fan = dot(tangent, p / rect.zw) * splay;
                vec2 axis = normalize(normal + tangent * fan * 2.8 + vec2(.00001));
                vec3 surfaceNormal = vec3(axis * slope * .98, sqrt(1. - pow(slope * .98, 2.)));
                float index = 1. + .52 * refraction;
                vec3 ray = refract(vec3(0., 0., -1.), surfaceNormal, 1. / index);
                float thickness = min(shortSide * 1.45, depth * 270.);
                vec2 bend = ray.xy / max(.1, -ray.z) * thickness;
                vec2 point = (rect.xy + uv * rect.zw + bend) / viewSize;
                vec3 color = sampleGlass(point);
                if (dispersion > 0.) {
                    vec2 split = bend * dispersion * .22 / viewSize;
                    color.r = sampleGlass(point - split).r;
                    color.b = sampleGlass(point + split).b;
                }
                // Transmission redirects the scene color without adding light.
                float amount = smoothstep(0., 12., length(bend)) * slope * .78;
                transmission = vec4(color * amount, amount);
            }

            // Key light is a separate rim reflection. It still works on a flat, clear pane.
            vec2 direction = vec2(cos(angle), sin(angle));
            float lit = pow(max(dot(normal, direction), 0.), 3.);
            float rim = 1. - smoothstep(.55, 3., -edge);
            float highlight = light * lit * rim * .88;
            vec4 color = vec4(vec3(1., .97, .92) * highlight, highlight)
                + transmission * (1. - highlight);
            gl_FragColor = vec4(color.rgb / max(color.a, .001), color.a * coverage);
        }`;

    const panel = document.getElementById("glass-controls");
    const status = panel?.querySelector(".glass-status");
    const fieldset = panel?.querySelector("fieldset");
    const glassSurfaces = [...document.querySelectorAll("[data-liquid-glass]")];
    const values = Object.fromEntries(Object.entries(controls).map(([key, control]) => [key, control.value]));
    const inputs = new Map();
    let refresh = () => {};

    function updateBackdropBlur() {
        const radius = 40 * values.frost / 100;
        for (const surface of glassSurfaces) {
            const filter = radius ? `blur(${radius}px)` : "none";
            surface.style.setProperty("-webkit-backdrop-filter", filter);
            surface.style.setProperty("backdrop-filter", filter);
        }
    }

    function bindControls() {
        const sliders = panel?.querySelector(".glass-sliders");
        if (!sliders) return;
        for (const [key, control] of Object.entries(controls)) {
            const label = document.createElement("label");
            const name = document.createElement("span");
            const input = document.createElement("input");
            const output = document.createElement("output");
            name.className = output.className = "p2";
            name.textContent = control.label;
            input.type = "range";
            input.min = control.min;
            input.max = control.max;
            input.value = control.value;
            input.id = `glass-${key}`;
            output.htmlFor = input.id;
            label.htmlFor = input.id;
            const update = () => {
                values[key] = input.valueAsNumber;
                output.value = input.value + (control.unit || "");
            };
            input.addEventListener("input", () => {
                update();
                if (key === "frost") updateBackdropBlur();
                refresh();
            });
            update();
            inputs.set(key, { input, update });
            label.append(name, input, output);
            sliders.append(label);
        }

        panel.querySelector("button")?.addEventListener("click", () => {
            for (const [key, { input, update }] of inputs) {
                input.value = controls[key].value;
                update();
            }
            updateBackdropBlur();
            refresh();
        });
    }

    bindControls();

    function makeProgram(gl) {
        const program = gl.createProgram();
        for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                throw new Error(gl.getShaderInfoLog(shader));
            }
            gl.attachShader(program, shader);
            gl.deleteShader(shader);
        }
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
        return program;
    }

    function startGlass() {
        const renderer = document.createElement("canvas");
        const gl = renderer.getContext("webgl", { antialias: false, depth: false, premultipliedAlpha: false });
        if (!gl) return;

        const program = makeProgram(gl);
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const position = gl.getAttribLocation(program, "position");
        gl.enableVertexAttribArray(position);
        gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

        const uniforms = Object.fromEntries(
            ["backdrop", "viewSize", "rect", "radii", ...Object.keys(controls)]
                .map(name => [name, gl.getUniformLocation(program, name)]),
        );
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.uniform1i(uniforms.backdrop, 0);

        const scene = document.createElement("canvas");
        const painter = scene.getContext("2d", { alpha: false });
        const surfaces = glassSurfaces.map(element => {
            const canvas = document.createElement("canvas");
            canvas.className = "glass-render";
            canvas.setAttribute("aria-hidden", "true");
            element.prepend(canvas);
            return { element, canvas, context: canvas.getContext("2d") };
        });
        const sections = [...document.querySelectorAll("main > section, main > .chapter-transition")].map(element => {
            const style = getComputedStyle(element);
            return {
                element,
                background: style.backgroundColor,
                photo: style.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/)?.[1],
                wash: style.backgroundImage.startsWith("linear-gradient"),
                images: [...element.querySelectorAll("img")].filter(image => !image.closest("[data-liquid-glass]")),
            };
        });
        const paper = getComputedStyle(document.body).backgroundColor;
        const assets = new Map();
        const textureLimit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 1600);
        let frame = 0;
        let sceneDirty = true;

        function asset(url) {
            if (!assets.has(url)) {
                const image = new Image();
                const parsed = new URL(url, document.baseURI);
                // Local files have opaque origins in Chrome. Use packaged copies for that mode.
                const source = parsed.protocol === "file:"
                    ? window.liquidGlassFileTextures?.[decodeURIComponent(parsed.pathname.split("/").pop())]
                    : parsed.href;
                if (source) {
                    if (/^https?:/.test(source)) image.crossOrigin = "anonymous";
                    image.addEventListener("load", invalidateScene, { once: true });
                    image.src = source;
                }
                assets.set(url, image);
            }
            return assets.get(url);
        }

        function cover(image, box, position = [.5, .5]) {
            if (!image.naturalWidth || !box.width || !box.height) return;
            const scale = Math.max(box.width / image.naturalWidth, box.height / image.naturalHeight);
            const width = box.width / scale;
            const height = box.height / scale;
            painter.drawImage(image, (image.naturalWidth - width) * position[0], (image.naturalHeight - height) * position[1],
                width, height, box.left, box.top, box.width, box.height);
        }

        function isVisible(box) {
            return box.width > 0 && box.height > 0 && box.right > 0 &&
                box.bottom > 0 && box.top < innerHeight && box.left < innerWidth;
        }

        function paintScene(scale) {
            painter.setTransform(scale, 0, 0, scale, 0, 0);
            painter.fillStyle = paper;
            painter.fillRect(0, 0, innerWidth, innerHeight);
            for (const section of sections) {
                const bounds = section.element.getBoundingClientRect();
                if (!isVisible(bounds)) continue;
                painter.save();
                painter.beginPath();
                painter.rect(bounds.left, bounds.top, bounds.width, bounds.height);
                painter.clip();
                painter.fillStyle = section.background;
                painter.fillRect(bounds.left, bounds.top, bounds.width, bounds.height);
                if (section.photo) cover(asset(section.photo), bounds);
                if (section.wash) {
                    painter.fillStyle = "rgba(237, 232, 225, .74)";
                    painter.fillRect(bounds.left, bounds.top, bounds.width, bounds.height);
                }
                for (const image of section.images) {
                    if (!image.currentSrc || !image.complete) continue;
                    const box = image.getBoundingClientRect();
                    if (!isVisible(box)) continue;
                    const clipped = image.parentElement.getBoundingClientRect();
                    const styles = getComputedStyle(image.parentElement);
                    const radii = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"]
                        .map(corner => parseFloat(styles[`border${corner}Radius`]) || 0);
                    const position = getComputedStyle(image).objectPosition.split(" ").slice(0, 2)
                        .map(value => value.endsWith("%") ? parseFloat(value) / 100 : .5);
                    painter.save();
                    painter.beginPath();
                    painter.roundRect(clipped.left, clipped.top, clipped.width, clipped.height, radii);
                    painter.clip();
                    cover(asset(image.currentSrc), box, position);
                    painter.restore();
                }
                painter.restore();
            }
        }

        function draw() {
            frame = 0;
            if (gl.isContextLost()) return;
            const scale = Math.min(1, textureLimit / Math.max(innerWidth, innerHeight));
            const width = Math.max(1, Math.floor(innerWidth * scale));
            const height = Math.max(1, Math.floor(innerHeight * scale));
            if (scene.width !== width || scene.height !== height) {
                scene.width = renderer.width = width;
                scene.height = renderer.height = height;
                sceneDirty = true;
            }

            const visible = surfaces.map(surface => ({
                ...surface,
                box: surface.element.getBoundingClientRect(),
            })).filter(({ box, element }) => isVisible(box) && getComputedStyle(element).visibility === "visible");
            if (!visible.length) return;

            if (sceneDirty) {
                paintScene(scale);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, scene);
                sceneDirty = false;
            }
            gl.uniform2f(uniforms.viewSize, innerWidth, innerHeight);
            for (const [name, value] of Object.entries(values)) {
                gl.uniform1f(uniforms[name], name === "angle" ? value * Math.PI / 180 : value / 100);
            }

            for (const { box, element, canvas, context } of visible) {
                const w = Math.max(1, Math.min(width, Math.round(box.width * scale)));
                const h = Math.max(1, Math.min(height, Math.round(box.height * scale)));
                const styles = getComputedStyle(element);
                const maxRadius = Math.min(box.width, box.height) / 2;
                const radii = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"]
                    .map(corner => Math.min(maxRadius, parseFloat(styles[`border${corner}Radius`]) || 0));
                gl.viewport(0, 0, w, h);
                gl.uniform4f(uniforms.rect, box.left, box.top, box.width, box.height);
                gl.uniform4fv(uniforms.radii, radii);
                gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
                if (canvas.width !== w) canvas.width = w;
                if (canvas.height !== h) canvas.height = h;
                context.globalCompositeOperation = "copy";
                context.drawImage(renderer, 0, height - h, w, h, 0, 0, w, h);
                element.classList.add("webgl-glass-active");
            }
        }

        function schedule() {
            if (!frame) frame = requestAnimationFrame(draw);
        }

        function invalidateScene() {
            sceneDirty = true;
            schedule();
        }

        refresh = schedule;
        window.addEventListener("scroll", invalidateScene, { passive: true });
        window.addEventListener("resize", invalidateScene);
        window.addEventListener("load", invalidateScene);
        document.addEventListener("load", invalidateScene, true);
        document.addEventListener("transitionend", invalidateScene);
        renderer.addEventListener("webglcontextlost", () => {
            for (const { element } of surfaces) {
                element.classList.remove("webgl-glass-active");
                element.style.removeProperty("-webkit-backdrop-filter");
                element.style.removeProperty("backdrop-filter");
            }
            if (status) status.textContent = "WebGL paused. Reload to resume tuning.";
            if (fieldset) fieldset.disabled = true;
        });
        if (status) status.textContent = "WebGL active";
        if (fieldset) fieldset.disabled = false;
        updateBackdropBlur();
        schedule();
    }

    function initialize() {
        try {
            startGlass();
        } catch (error) {
            console.warn("WebGL liquid glass could not start.", error);
        }
    }

    if ("requestIdleCallback" in window) requestIdleCallback(initialize, { timeout: 600 });
    else setTimeout(initialize, 0);
})();
