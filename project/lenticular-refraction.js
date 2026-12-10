/* Load with defer. Add class="lenticular-background" to a section with a CSS background.
   Set data-preset on the script tag to exported JSON and data-controls for a live editor. */
(() => {
    const script = document.currentScript;
    const fields = {
        overallScale: { label: "Overall scale (×)", value: 1, min: .25, max: 16, step: .25 },
        ridgeSize: { label: "Ridge size (px)", value: 16, min: 2, max: 96, step: 1 },
        angle: { label: "Ridge direction", value: "45", options: ["0", "45", "90", "135"] },
        strength: { label: "Strength", value: 26, min: 0, max: 80, step: 1 },
        smoothness: { label: "Smoothness (%)", value: 100, min: 0, max: 100, step: 1 },
        frost: { label: "Frost (px)", value: .65, min: 0, max: 8, step: .05 },
        dispersion: { label: "Dispersion", value: 3, min: 0, max: 20, step: .5 },
        grain: { label: "Grain mix (%)", value: 51, min: 0, max: 100, step: 1 },
        fineGrain: { label: "Fine grain (%)", value: 0, min: 0, max: 100, step: 1 },
        grainWidth: { label: "Grain width (px)", value: 2.65, min: 1, max: 24, step: .05 },
        grainHeight: { label: "Grain height (px)", value: 4.35, min: 1, max: 24, step: .05 },
        octaves: { label: "Grain detail", value: 2, min: 1, max: 4, step: 1 },
        seed: { label: "Grain seed", value: 19, min: 0, max: 300, step: 1 },
        edge: { label: "Frost edges", value: "none", options: ["none", "duplicate", "wrap"] },
    };

    function normalize(preset) {
        return Object.fromEntries(Object.entries(fields).map(([key, field]) => {
            const value = preset?.[key];
            if (field.options) return [key, field.options.includes(String(value)) ? String(value) : field.value];
            return [key, typeof value === "number" && Number.isFinite(value)
                ? Math.min(field.max, Math.max(field.min, value))
                : field.value];
        }));
    }

    let settings = normalize();
    try {
        settings = normalize(JSON.parse(script.dataset.preset || "{}"));
    } catch (error) {
        console.warn("Lenticular refraction preset could not be read. Using defaults.", error);
    }
    const initial = { ...settings };

    const styles = document.createElement("style");
    styles.textContent = `
        .lenticular-background { position: relative; isolation: isolate; overflow: clip; }
        .lenticular-background::before {
            content: ""; position: absolute; top: 50%; left: 50%; z-index: -1;
            box-sizing: content-box;
            width: calc(100% / var(--lenticular-zoom));
            height: calc(100% / var(--lenticular-zoom));
            padding: var(--lenticular-overscan);
            pointer-events: none;
            background: inherit;
            background-origin: content-box;
            background-repeat: repeat;
            filter: url("#lenticular-refraction");
            transform: translate(-50%, -50%) scale(var(--lenticular-zoom));
        }
        .lenticular-controls summary { cursor: pointer; }
        .lenticular-controls[open] {
            position: fixed; z-index: 81; bottom: 12px; left: 12px;
            width: min(365px, calc(100vw - 24px)); max-height: calc(100dvh - 24px);
            overflow: auto; padding: 12px; color: #231e1a; background: #f6f1ea;
            border: 1px solid #b7afa4; border-radius: 12px;
            box-shadow: 0 8px 28px #241a1633; font: 14px/1.4 system-ui, sans-serif;
        }
        .lenticular-controls label {
            display: grid; grid-template-columns: minmax(0, 1fr) 105px;
            gap: 8px; align-items: center; margin-top: 6px;
        }
        .lenticular-controls input, .lenticular-controls select, .lenticular-controls textarea {
            box-sizing: border-box; width: 100%; min-width: 0; font: inherit;
        }
        .lenticular-controls .p2 { font: inherit; }
        .lenticular-controls textarea { grid-column: 1 / -1; }
        .lenticular-controls button { margin: 8px 8px 0 0; font: inherit; }
    `;
    document.head.append(styles);

    const ns = "http://www.w3.org/2000/svg";
    function svg(name, attributes, parent) {
        const element = document.createElementNS(ns, name);
        for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
        parent.append(element);
        return element;
    }

    const library = svg("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute" }, document.body);
    const defs = svg("defs", {}, library);
    const filter = svg("filter", {
        id: "lenticular-refraction", x: 0, y: 0, width: "100%", height: "100%",
        "color-interpolation-filters": "sRGB",
    }, defs);
    const tile = svg("feImage", { result: "lens-tile" }, filter);
    svg("feTile", { in: "lens-tile", result: "lenses" }, filter);
    const grain = svg("feTurbulence", { type: "fractalNoise", result: "grain" }, filter);
    const mix = svg("feComposite", { in: "lenses", in2: "grain", operator: "arithmetic", result: "broad-displacement" }, filter);
    const fineNoise = svg("feTurbulence", {
        type: "fractalNoise", baseFrequency: ".7 .54", numOctaves: 2, result: "fine-noise",
    }, filter);
    const detail = svg("feComposite", {
        in: "broad-displacement", in2: "fine-noise", operator: "arithmetic", result: "displacement",
    }, filter);
    const blur = svg("feGaussianBlur", { in: "SourceGraphic", result: "frosted" }, filter);
    const channels = ["red", "green", "blue"].map((color, index) => {
        const warp = svg("feDisplacementMap", {
            in: "frosted", in2: "displacement", xChannelSelector: "R", yChannelSelector: "G",
            result: color + "-warp",
        }, filter);
        const matrix = Array.from({ length: 20 }, (_, i) => Number(i === index * 6 || i === 18));
        svg("feColorMatrix", { in: color + "-warp", values: matrix.join(" "), result: color }, filter);
        return warp;
    });
    svg("feBlend", { in: "red", in2: "green", mode: "screen", result: "red-green" }, filter);
    svg("feBlend", { in: "red-green", in2: "blue", mode: "screen" }, filter);

    let tileKey;
    function render() {
        const { overallScale, ridgeSize, angle, smoothness, strength, dispersion, frost } = settings;
        const nextKey = [ridgeSize, angle, smoothness].join("/");
        if (tileKey !== nextKey) {
            const [x, y] = {
                0: [ridgeSize, 0], 45: [ridgeSize / 2, ridgeSize / 2],
                90: [0, ridgeSize], 135: [-ridgeSize / 2, ridgeSize / 2],
            }[angle];
            const stops = Array.from({ length: 17 }, (_, i) => {
                const t = i / 16;
                const smooth = Math.sin(t * 2 * Math.PI);
                const sharp = t === 1 ? 1 : 2 * t - 1;
                const profile = smooth * smoothness / 100 + sharp * (1 - smoothness / 100);
                const red = Math.round(128 + profile * 118);
                return `<stop offset="${t}" stop-color="rgb(${red},${256 - red},128)"/>`;
            }).join("");
            const image = `<svg xmlns="${ns}" width="${ridgeSize}" height="${ridgeSize}">
                <defs><linearGradient id="ridges" gradientUnits="userSpaceOnUse" x2="${x}" y2="${y}" spreadMethod="repeat">${stops}</linearGradient></defs>
                <rect width="100%" height="100%" fill="url(#ridges)"/></svg>`;
            tile.setAttribute("width", ridgeSize);
            tile.setAttribute("height", ridgeSize);
            tile.setAttribute("href", "data:image/svg+xml," + encodeURIComponent(image));
            tileKey = nextKey;
        }
        grain.setAttribute("baseFrequency", `${1 / settings.grainWidth} ${1 / settings.grainHeight}`);
        grain.setAttribute("numOctaves", Math.round(settings.octaves));
        grain.setAttribute("seed", Math.round(settings.seed));
        fineNoise.setAttribute("seed", Math.round(settings.seed) + 1);
        mix.setAttribute("k2", 1 - settings.grain / 100);
        mix.setAttribute("k3", settings.grain / 100);
        detail.setAttribute("k2", 1 - settings.fineGrain / 100);
        detail.setAttribute("k3", settings.fineGrain / 100);
        blur.setAttribute("stdDeviation", frost);
        blur.setAttribute("edgeMode", settings.edge);
        const fringe = Math.min(strength, dispersion);
        channels.forEach((channel, index) => channel.setAttribute("scale", strength + (1 - index) * fringe));
        const padding = Math.max(2, Math.ceil((strength + fringe) / 2 + frost * 3 + 2));
        document.documentElement.style.setProperty("--lenticular-overscan", `${padding}px`);
        document.documentElement.style.setProperty("--lenticular-zoom", overallScale);
    }

    render();
    if (!script.hasAttribute("data-controls")) return;

    const panel = document.createElement("details");
    panel.className = "lenticular-controls";
    panel.innerHTML = '<summary><span class="p2">Pattern refraction controls</span></summary><button type="button"><span class="p2">Reset</span></button>';
    const reset = panel.querySelector("button");
    const inputs = new Map();
    for (const [key, field] of Object.entries(fields)) {
        const label = document.createElement("label");
        const name = document.createElement("span");
        name.className = "p2";
        name.textContent = field.label;
        label.append(name);
        const input = document.createElement(field.options ? "select" : "input");
        if (field.options) {
            for (const value of field.options) {
                const text = key === "angle" ? value + "°" : { none: "Transparent", duplicate: "Extend", wrap: "Wrap" }[value];
                input.add(new Option(text, value));
            }
        } else {
            Object.assign(input, { type: "number", min: field.min, max: field.max, step: field.step });
        }
        input.value = settings[key];
        label.append(input);
        panel.insertBefore(label, reset);
        inputs.set(key, input);
        input.addEventListener("input", () => {
            const value = field.options ? input.value : input.valueAsNumber;
            if (typeof value === "number" && !Number.isFinite(value)) return;
            settings = normalize({ ...settings, [key]: value });
            update();
        });
        input.addEventListener("change", () => { input.value = settings[key]; });
    }

    const exportLabel = document.createElement("label");
    const presetName = document.createElement("span");
    presetName.className = "p2";
    presetName.textContent = "Preset JSON";
    exportLabel.append(presetName);
    const exported = document.createElement("textarea");
    exported.readOnly = true;
    exported.rows = 4;
    exported.spellcheck = false;
    exportLabel.append(exported);
    panel.append(exportLabel);

    const copy = document.createElement("button");
    copy.type = "button";
    const copyText = document.createElement("span");
    copyText.className = "p2";
    copy.append(copyText);
    copyText.textContent = "Copy preset";
    panel.append(copy);
    copy.addEventListener("click", async () => {
        exported.focus();
        exported.select();
        try {
            await navigator.clipboard.writeText(exported.value);
            copyText.textContent = "Copied";
        } catch {
            copyText.textContent = "Preset selected";
        }
    });
    reset.addEventListener("click", () => {
        settings = { ...initial };
        for (const [key, input] of inputs) input.value = settings[key];
        update();
    });

    let frame = 0;
    function update() {
        exported.value = JSON.stringify(settings, null, 2);
        copyText.textContent = "Copy preset";
        if (!frame) frame = requestAnimationFrame(() => {
            frame = 0;
            render();
        });
    }

    (document.querySelector("footer") || document.body).append(panel);
    update();
})();
