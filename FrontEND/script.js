
document.addEventListener("DOMContentLoaded", () => {

const $ = id => document.getElementById(id);

const canvas = $("editorCanvas");
const ctx = canvas.getContext("2d");
const workspace = $("imageWorkspace");
const imageInput = $("imageInput");

const baseCanvas = document.createElement("canvas");
const baseCtx = baseCanvas.getContext("2d");

const brushCanvas = document.createElement("canvas");
const brushCtx = brushCanvas.getContext("2d");

const backupCanvas = document.createElement("canvas");
const backupCtx = backupCanvas.getContext("2d");

let originalImage = new Image();
let activeObjectURL = null;
let imageLoaded = false;

let currentTool = "crop";
let previewFilter = null;

let brushColor = "#ff3030";
let brushSize = 8;

let zoom = 100;
let panX = 0;
let panY = 0;

let isDrawing = false;
let isSelecting = false;
let isPanning = false;
let isOriginalView = false;

let startX = 0;
let startY = 0;
let lastX = 0;
let lastY = 0;

let cropSelection = null;

let history = [];
let historyIndex = -1;
let adjustmentTimer = null;

const MAX_HISTORY = 30;

let adjustments = {
    brightness: 0,
    contrast: 10,
    saturation: 0,
    exposure: 0,
    highlights: 0,
    shadows: 0
};

let settings = {
    rotation: 0,
    flipX: false,
    flipY: false
};

const toolPanels = {
    crop: "cropSettings",
    resize: "resizeSettings",
    rotate: "rotateSettings",
    flip: "flipSettings",
    text: "textSettings",
    brush: "brushSettings",
    eraser: "brushSettings"
};

const filterNames = {
    grayscale: "Grayscale",
    bw: "B&W",
    blur: "Blur",
    sharpen: "Sharpen",
    sepia: "Sepia",
    vibrance: "Vibrance"
};

/* IMAGE UPLOAD */

function openImage() {
    imageInput.click();
}

$("newProject").addEventListener("click", openImage);
$("uploadButton").addEventListener("click", openImage);

imageInput.addEventListener("change", event => {
    const file = event.target.files?.[0];

    if (!file) return;

    if (!file.type.startsWith("image/")) {
        alert("Please select a valid image.");
        imageInput.value = "";
        return;
    }

    const objectURL = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
        try {
            loadImage(image, objectURL);
        } catch (error) {
            console.error(error);
            URL.revokeObjectURL(objectURL);
            alert("Unable to load this image.");
        }
    };

    image.onerror = () => {
        URL.revokeObjectURL(objectURL);
        alert("Unable to open this image.");
        imageInput.value = "";
    };

    image.src = objectURL;
});

function loadImage(image, objectURL) {
    if (activeObjectURL) {
        URL.revokeObjectURL(activeObjectURL);
    }

    activeObjectURL = objectURL;
    originalImage = image;

    baseCanvas.width = image.naturalWidth;
    baseCanvas.height = image.naturalHeight;

    baseCtx.clearRect(0, 0, baseCanvas.width, baseCanvas.height);
    baseCtx.drawImage(image, 0, 0);

    brushCanvas.width = baseCanvas.width;
    brushCanvas.height = baseCanvas.height;

    brushCtx.clearRect(0, 0, brushCanvas.width, brushCanvas.height);

    imageLoaded = true;
    currentTool = "crop";
    previewFilter = null;

    zoom = 100;
    panX = 0;
    panY = 0;

    isDrawing = false;
    isSelecting = false;
    isPanning = false;
    isOriginalView = false;

    cropSelection = null;

    adjustments = {
        brightness: 0,
        contrast: 10,
        saturation: 0,
        exposure: 0,
        highlights: 0,
        shadows: 0
    };

    settings = {
        rotation: 0,
        flipX: false,
        flipY: false
    };

    history = [];
    historyIndex = -1;

    $("emptyState").style.display = "none";
    $("originalLarge").style.display = "none";
    canvas.style.display = "block";

    $("originalBtn").classList.remove("selected");
    $("editedBtn").classList.add("selected");

    document.querySelectorAll('input[type="range"]:not(#brushSize)').forEach(input => {
        const value = input.id === "contrast" ? 10 : 0;
        input.value = value;
        $(input.id + "Value").textContent = value;
    });

    $("cropRatio").value = "free";
    $("customRatioFields").classList.remove("visible");

    $("resizeWidth").value = baseCanvas.width;
    $("resizeHeight").value = baseCanvas.height;

    $("textContent").value = "";
    $("fontSize").value = 50;
    $("fontColor").value = "#ffffff";
    $("fontFamily").value = "Arial";
    $("fontWeight").value = "normal";

    brushSize = 8;
    brushColor = "#ff3030";

    $("brushSize").value = 8;
    $("brushSizeValue").textContent = 8;
    $("customBrushColor").value = brushColor;

    document.querySelectorAll(".color-option").forEach(button => {
        button.classList.toggle(
            "selected",
            button.dataset.color === brushColor
        );
    });

    updateFilterUI();
    setActiveTool(document.querySelector('[data-tool="crop"]'));

    saveHistory("Open Image");
    renderImage();

    imageInput.value = "";
}

/* TOOL SELECTION */

function setActiveTool(button) {
    document.querySelectorAll(".tool-btn").forEach(item => {
        item.classList.remove("active");
    });

    Object.values(toolPanels).forEach(id => {
        $(id).classList.remove("visible");
    });

    $("panTool").classList.toggle("active", currentTool === "pan");
    $("zoomTool").classList.toggle("active", currentTool === "zoom");

    if (button) button.classList.add("active");

    if (toolPanels[currentTool]) {
        $(toolPanels[currentTool]).classList.add("visible");
    }

    if (currentTool === "resize" && imageLoaded) {
        updateResizeFields();
    }

    const cursors = {
        crop: "crosshair",
        brush: "crosshair",
        eraser: "crosshair",
        text: "text",
        pan: "grab",
        zoom: "zoom-in"
    };

    canvas.style.cursor = cursors[currentTool] || "default";
}

function cancelOperation(restoreStroke = true) {
    if (isDrawing && restoreStroke) {
        brushCtx.globalCompositeOperation = "source-over";
        brushCtx.clearRect(0, 0, brushCanvas.width, brushCanvas.height);
        brushCtx.drawImage(backupCanvas, 0, 0);
    }

    isDrawing = false;
    isSelecting = false;
    isPanning = false;
    cropSelection = null;

    brushCtx.globalCompositeOperation = "source-over";
    brushCtx.closePath();

    $("applyCrop").disabled = true;
}

function discardFilterPreview() {
    previewFilter = null;
    updateFilterUI();
}

function selectTool(tool, button) {
    cancelOperation();

    if (currentTool === "filter") {
        discardFilterPreview();
    }

    currentTool = tool;

    setActiveTool(button);

    if (imageLoaded) renderImage();
}

document.querySelectorAll(".tool-btn").forEach(button => {
    button.addEventListener("click", () => {
        selectTool(button.dataset.tool, button);
    });
});

$("panTool").addEventListener("click", () => selectTool("pan", null));
$("zoomTool").addEventListener("click", () => selectTool("zoom", null));

/* IMAGE TRANSFORMATIONS */

function getOrientedCanvas(source) {
    const rotated = settings.rotation % 180 !== 0;

    const output = document.createElement("canvas");

    output.width = rotated ? source.height : source.width;
    output.height = rotated ? source.width : source.height;

    const outputCtx = output.getContext("2d");

    outputCtx.translate(output.width / 2, output.height / 2);

    outputCtx.scale(
        settings.flipX ? -1 : 1,
        settings.flipY ? -1 : 1
    );

    outputCtx.rotate(settings.rotation * Math.PI / 180);

    outputCtx.drawImage(
        source,
        -source.width / 2,
        -source.height / 2
    );

    return output;
}

/* FILTER PROCESSING */

function getFilterCSS(filter) {
    switch (filter) {
        case "grayscale":
            return "grayscale(100%)";

        case "blur":
            return "blur(4px)";

        case "sepia":
            return "sepia(100%)";

        case "vibrance":
            return "saturate(180%)";

        default:
            return "none";
    }
}

function applyPixelFilter(context, width, height, type) {
    if (type !== "bw" && type !== "sharpen") return;

    const imageData = context.getImageData(0, 0, width, height);
    const data = imageData.data;

    if (type === "bw") {
        for (let i = 0; i < data.length; i += 4) {
            const luminance =
                0.299 * data[i] +
                0.587 * data[i + 1] +
                0.114 * data[i + 2];

            const value = luminance >= 128 ? 255 : 0;

            data[i] = value;
            data[i + 1] = value;
            data[i + 2] = value;
        }

        context.putImageData(imageData, 0, 0);
        return;
    }

    const source = new Uint8ClampedArray(data);
    const kernel = [0, -1, 0, -1, 5, -1, 0, -1, 0];

    for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
            for (let c = 0; c < 3; c++) {
                let value = 0;

                for (let ky = -1; ky <= 1; ky++) {
                    for (let kx = -1; kx <= 1; kx++) {
                        const index =
                            ((y + ky) * width + x + kx) * 4 + c;

                        value += source[index] *
                            kernel[(ky + 1) * 3 + kx + 1];
                    }
                }

                data[(y * width + x) * 4 + c] =
                    Math.max(0, Math.min(255, value));
            }
        }
    }

    context.putImageData(imageData, 0, 0);
}

function applyFilterToCanvas(source, filter) {
    const output = document.createElement("canvas");

    output.width = source.width;
    output.height = source.height;

    const outputCtx = output.getContext("2d");

    outputCtx.filter = getFilterCSS(filter);
    outputCtx.drawImage(source, 0, 0);
    outputCtx.filter = "none";

    applyPixelFilter(outputCtx, output.width, output.height, filter);

    return output;
}

function updateFilterUI() {
    document.querySelectorAll(".filter-item").forEach(item => {
        const filterButton = item.querySelector(".filter-btn");
        const applyButton = item.querySelector(".filter-apply");

        const selected =
            filterButton.dataset.filter === previewFilter;

        item.classList.toggle("selected", selected);
        filterButton.classList.toggle("active", selected);

        applyButton.disabled = !selected;
    });
}

function selectFilter(filter) {
    if (!imageLoaded) {
        alert("Please upload an image first.");
        return;
    }

    cancelOperation();

    currentTool = "filter";
    previewFilter = filter;

    setActiveTool(null);
    updateFilterUI();
    renderImage();
}

document.querySelectorAll(".filter-btn").forEach(button => {
    button.addEventListener("click", () => {
        selectFilter(button.dataset.filter);
    });
});

function applySelectedFilter(filter) {
    if (!imageLoaded || currentTool !== "filter") return;
    if (previewFilter !== filter) return;

    try {
        const filteredCanvas = applyFilterToCanvas(baseCanvas, filter);

        baseCanvas.width = filteredCanvas.width;
        baseCanvas.height = filteredCanvas.height;

        baseCtx.clearRect(0, 0, baseCanvas.width, baseCanvas.height);
        baseCtx.drawImage(filteredCanvas, 0, 0);

        previewFilter = null;
        currentTool = "none";

        updateFilterUI();

        saveHistory(filterNames[filter] + " filter applied");

        renderImage();

    } catch (error) {
        console.error("Filter error:", error);
        alert("Unable to apply this filter. Try a smaller image.");
    }
}

document.querySelectorAll(".filter-apply").forEach(button => {
    button.addEventListener("click", () => {
        const filter = button.dataset.applyFilter;

        if (!imageLoaded || currentTool !== "filter" || previewFilter !== filter) {
            return;
        }

        applySelectedFilter(filter);
    });
});

/* ADJUSTMENTS */

function getAdjustmentFilter() {
    const brightness =
        100 + adjustments.brightness + adjustments.exposure * 0.7;

    const contrast = 100 + adjustments.contrast;
    const saturation = 100 + adjustments.saturation;

    return (
        `brightness(${Math.max(0, brightness)}%) ` +
        `contrast(${Math.max(0, contrast)}%) ` +
        `saturate(${Math.max(0, saturation)}%)`
    );
}

function applyToneAdjustments(context, width, height) {
    if (adjustments.highlights === 0 && adjustments.shadows === 0) return;

    const imageData = context.getImageData(0, 0, width, height);
    const data = imageData.data;

    const highlights = adjustments.highlights / 100;
    const shadows = adjustments.shadows / 100;

    for (let i = 0; i < data.length; i += 4) {
        const luminance =
            (data[i] * 0.299 +
             data[i + 1] * 0.587 +
             data[i + 2] * 0.114) / 255;

        const amount =
            highlights * luminance * luminance * 100 +
            shadows * (1 - luminance) * (1 - luminance) * 100;

        data[i] = Math.max(0, Math.min(255, data[i] + amount));
        data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + amount));
        data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + amount));
    }

    context.putImageData(imageData, 0, 0);
}

/* RENDER IMAGE */

function renderImage(target = canvas) {
    if (!imageLoaded) return;

    const base = getOrientedCanvas(baseCanvas);
    const brush = getOrientedCanvas(brushCanvas);

    let processedBase = base;

    if (previewFilter) {
        processedBase = applyFilterToCanvas(base, previewFilter);
    }

    const output = document.createElement("canvas");

    output.width = base.width;
    output.height = base.height;

    const outputCtx = output.getContext("2d");

    outputCtx.filter = getAdjustmentFilter();
    outputCtx.drawImage(processedBase, 0, 0);
    outputCtx.filter = "none";

    applyToneAdjustments(outputCtx, output.width, output.height);

    outputCtx.drawImage(brush, 0, 0);

    target.width = output.width;
    target.height = output.height;

    const targetCtx = target.getContext("2d");

    targetCtx.clearRect(0, 0, target.width, target.height);
    targetCtx.drawImage(output, 0, 0);

    if (target === canvas) {
        fitCanvasToWorkspace();

        if (currentTool === "crop" && cropSelection) {
            drawCropSelection();
        }
    }
}

function fitCanvasToWorkspace() {
    if (!imageLoaded || isOriginalView) return;

    const availableWidth = workspace.clientWidth - 32;
    const availableHeight = workspace.clientHeight - 32;

    if (availableWidth <= 0 || availableHeight <= 0) return;

    const scale = Math.min(
        availableWidth / canvas.width,
        availableHeight / canvas.height
    );

    canvas.style.width = canvas.width * scale + "px";
    canvas.style.height = canvas.height * scale + "px";

    canvas.style.transform =
        `translate(${panX}px, ${panY}px) scale(${zoom / 100})`;

    $("zoomValue").textContent = zoom + "%";
}

function getCanvasPosition(event) {
    const rect = canvas.getBoundingClientRect();

    return {
        x: (event.clientX - rect.left) * canvas.width / rect.width,
        y: (event.clientY - rect.top) * canvas.height / rect.height
    };
}

function getBasePosition(x, y) {
    let dx = x - canvas.width / 2;
    let dy = y - canvas.height / 2;

    if (settings.flipX) dx = -dx;
    if (settings.flipY) dy = -dy;

    const angle = -settings.rotation * Math.PI / 180;

    return {
        x: dx * Math.cos(angle) - dy * Math.sin(angle) + baseCanvas.width / 2,
        y: dx * Math.sin(angle) + dy * Math.cos(angle) + baseCanvas.height / 2
    };
}

/* ZOOM */

$("zoomIn").addEventListener("click", () => {
    if (!imageLoaded) return;

    zoom = Math.min(zoom + 10, 300);
    fitCanvasToWorkspace();
});

$("zoomOut").addEventListener("click", () => {
    if (!imageLoaded) return;

    zoom = Math.max(zoom - 10, 20);

    if (zoom <= 100) {
        panX = 0;
        panY = 0;
    }

    fitCanvasToWorkspace();
});

/* CROP */

function getCropRatio() {
    const value = $("cropRatio").value;

    if (value === "free") return null;

    if (value === "custom") {
        const width = Number($("cropRatioWidth").value);
        const height = Number($("cropRatioHeight").value);

        return width > 0 && height > 0 ? width / height : null;
    }

    const parts = value.split(":").map(Number);

    return parts[0] / parts[1];
}

function calculateCropSelection(x1, y1, x2, y2) {
    let x = Math.min(x1, x2);
    let y = Math.min(y1, y2);

    let width = Math.abs(x2 - x1);
    let height = Math.abs(y2 - y1);

    const ratio = getCropRatio();

    if (ratio && width > 0 && height > 0) {
        if (width / height > ratio) {
            width = height * ratio;
        } else {
            height = width / ratio;
        }

        if (x2 < x1) x = x1 - width;
        if (y2 < y1) y = y1 - height;
    }

    const left = Math.max(0, x);
    const top = Math.max(0, y);
    const right = Math.min(canvas.width, x + width);
    const bottom = Math.min(canvas.height, y + height);

    return {
        x: left,
        y: top,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top)
    };
}

function drawCropSelection() {
    if (!cropSelection || currentTool !== "crop") return;

    const { x, y, width, height } = cropSelection;

    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.48)";

    ctx.fillRect(0, 0, canvas.width, y);
    ctx.fillRect(0, y + height, canvas.width, canvas.height - y - height);
    ctx.fillRect(0, y, x, height);
    ctx.fillRect(x + width, y, canvas.width - x - width, height);

    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(2, canvas.width / 600);
    ctx.setLineDash([10, 6]);
    ctx.strokeRect(x, y, width, height);
    ctx.setLineDash([]);

    ctx.restore();
}

$("cropRatio").addEventListener("change", () => {
    if (currentTool !== "crop") return;

    cropSelection = null;
    $("applyCrop").disabled = true;

    $("customRatioFields").classList.toggle(
        "visible",
        $("cropRatio").value === "custom"
    );

    if (imageLoaded) renderImage();
});

["cropRatioWidth", "cropRatioHeight"].forEach(id => {
    $(id).addEventListener("input", () => {
        if (currentTool !== "crop") return;

        cropSelection = null;
        $("applyCrop").disabled = true;

        if (imageLoaded) renderImage();
    });
});

$("applyCrop").addEventListener("click", () => {
    if (!imageLoaded || currentTool !== "crop" || !cropSelection) return;

    const { x, y, width, height } = cropSelection;

    if (width < 2 || height < 2) return;

    const base = getOrientedCanvas(baseCanvas);
    const brush = getOrientedCanvas(brushCanvas);

    const sx = Math.max(0, Math.round(x));
    const sy = Math.max(0, Math.round(y));

    const sw = Math.min(Math.round(width), base.width - sx);
    const sh = Math.min(Math.round(height), base.height - sy);

    if (sw < 2 || sh < 2) return;

    const newBase = document.createElement("canvas");
    const newBrush = document.createElement("canvas");

    newBase.width = newBrush.width = sw;
    newBase.height = newBrush.height = sh;

    newBase.getContext("2d").drawImage(base, sx, sy, sw, sh, 0, 0, sw, sh);
    newBrush.getContext("2d").drawImage(brush, sx, sy, sw, sh, 0, 0, sw, sh);

    baseCanvas.width = brushCanvas.width = sw;
    baseCanvas.height = brushCanvas.height = sh;

    baseCtx.drawImage(newBase, 0, 0);
    brushCtx.drawImage(newBrush, 0, 0);

    settings.rotation = 0;
    settings.flipX = false;
    settings.flipY = false;

    cropSelection = null;
    $("applyCrop").disabled = true;

    panX = 0;
    panY = 0;

    updateResizeFields();
    saveHistory("Crop applied");
    renderImage();
});

$("cancelCrop").addEventListener("click", () => {
    if (currentTool !== "crop") return;

    cropSelection = null;
    $("applyCrop").disabled = true;

    if (imageLoaded) renderImage();
});

/* RESIZE */

function updateResizeFields() {
    $("resizeWidth").value = baseCanvas.width;
    $("resizeHeight").value = baseCanvas.height;
}

$("resizeWidth").addEventListener("input", function() {
    if (!imageLoaded || currentTool !== "resize" || !$("lockAspect").checked) return;

    const width = Number(this.value);

    if (width > 0) {
        $("resizeHeight").value =
            Math.round(width * baseCanvas.height / baseCanvas.width);
    }
});

$("resizeHeight").addEventListener("input", function() {
    if (!imageLoaded || currentTool !== "resize" || !$("lockAspect").checked) return;

    const height = Number(this.value);

    if (height > 0) {
        $("resizeWidth").value =
            Math.round(height * baseCanvas.width / baseCanvas.height);
    }
});

$("applyResize").addEventListener("click", () => {
    if (!imageLoaded || currentTool !== "resize") return;

    const width = Number($("resizeWidth").value);
    const height = Number($("resizeHeight").value);

    if (!Number.isInteger(width) || !Number.isInteger(height) ||
        width < 1 || height < 1 || width > 10000 || height > 10000) {
        alert("Enter valid dimensions between 1 and 10000.");
        return;
    }

    const base = getOrientedCanvas(baseCanvas);
    const brush = getOrientedCanvas(brushCanvas);

    const newBase = document.createElement("canvas");
    const newBrush = document.createElement("canvas");

    newBase.width = newBrush.width = width;
    newBase.height = newBrush.height = height;

    newBase.getContext("2d").drawImage(base, 0, 0, width, height);
    newBrush.getContext("2d").drawImage(brush, 0, 0, width, height);

    baseCanvas.width = brushCanvas.width = width;
    baseCanvas.height = brushCanvas.height = height;

    baseCtx.drawImage(newBase, 0, 0);
    brushCtx.drawImage(newBrush, 0, 0);

    settings.rotation = 0;
    settings.flipX = false;
    settings.flipY = false;

    panX = 0;
    panY = 0;

    saveHistory("Image resized");
    renderImage();
});

$("cancelResize").addEventListener("click", () => {
    if (imageLoaded && currentTool === "resize") {
        updateResizeFields();
    }
});

/* ROTATE */

function rotateImage(degrees) {
    if (!imageLoaded || currentTool !== "rotate") return;

    settings.rotation =
        (settings.rotation + degrees + 360) % 360;

    panX = 0;
    panY = 0;

    saveHistory("Image rotated");
    renderImage();
}

$("rotateLeft").addEventListener("click", () => rotateImage(-90));
$("rotateRight").addEventListener("click", () => rotateImage(90));

/* FLIP */

function flipImage(axis) {
    if (!imageLoaded || currentTool !== "flip") return;

    if (axis === "horizontal") {
        settings.flipX = !settings.flipX;
    } else {
        settings.flipY = !settings.flipY;
    }

    saveHistory("Image flipped");
    renderImage();
}

$("flipHorizontal").addEventListener("click", () => flipImage("horizontal"));
$("flipVertical").addEventListener("click", () => flipImage("vertical"));

/* TEXT */

function addText(x, y) {
    if (!imageLoaded || currentTool !== "text") return;

    const text = $("textContent").value;
    const size = Number($("fontSize").value);

    if (!text.trim()) {
        alert("Please enter some text first.");
        return;
    }

    if (!Number.isFinite(size) || size < 8 || size > 500) {
        alert("Font size must be between 8 and 500.");
        return;
    }

    const position = getBasePosition(x, y);

    saveHistory("Text added");

    baseCtx.save();

    baseCtx.font =
        `${$("fontWeight").value} ${size}px "${$("fontFamily").value}"`;

    baseCtx.fillStyle = $("fontColor").value;
    baseCtx.textBaseline = "top";

    if ($("textShadow").checked) {
        baseCtx.shadowColor = "rgba(0,0,0,0.65)";
        baseCtx.shadowBlur = Math.max(2, size / 12);
        baseCtx.shadowOffsetX = 2;
        baseCtx.shadowOffsetY = 2;
    }

    text.split("\n").forEach((line, index) => {
        baseCtx.fillText(
            line,
            position.x,
            position.y + index * size * 1.25
        );
    });

    baseCtx.restore();

    renderImage();
}

/* BRUSH AND ERASER */

document.querySelectorAll(".color-option").forEach(button => {
    button.addEventListener("click", () => {
        if (currentTool !== "brush") return;

        brushColor = button.dataset.color;
        $("customBrushColor").value = brushColor;

        document.querySelectorAll(".color-option").forEach(item => {
            item.classList.remove("selected");
        });

        button.classList.add("selected");
    });
});

$("customBrushColor").addEventListener("input", function() {
    if (currentTool !== "brush") return;

    brushColor = this.value;

    document.querySelectorAll(".color-option").forEach(item => {
        item.classList.toggle(
            "selected",
            item.dataset.color.toLowerCase() === brushColor.toLowerCase()
        );
    });
});

$("brushSize").addEventListener("input", function() {
    brushSize = Number(this.value);
    $("brushSizeValue").textContent = brushSize;
});

/* MOUSE INTERACTIONS */

canvas.addEventListener("pointerdown", event => {
    if (!imageLoaded || isOriginalView || event.button !== 0) return;

    if (currentTool === "pan") {
        isPanning = true;

        lastX = event.clientX;
        lastY = event.clientY;

        canvas.setPointerCapture(event.pointerId);
        canvas.style.cursor = "grabbing";
        return;
    }

    if (currentTool === "zoom") {
        zoom = Math.min(zoom + 10, 300);
        fitCanvasToWorkspace();
        return;
    }

    if (!["crop", "brush", "eraser", "text"].includes(currentTool)) return;

    const position = getCanvasPosition(event);

    startX = position.x;
    startY = position.y;

    if (currentTool === "text") {
        addText(startX, startY);
        return;
    }

    if (currentTool === "crop") {
        isSelecting = true;
        cropSelection = null;

        $("applyCrop").disabled = true;

        canvas.setPointerCapture(event.pointerId);
        return;
    }

    if (currentTool === "brush" || currentTool === "eraser") {
        isDrawing = true;

        backupCanvas.width = brushCanvas.width;
        backupCanvas.height = brushCanvas.height;

        backupCtx.clearRect(0, 0, backupCanvas.width, backupCanvas.height);
        backupCtx.drawImage(brushCanvas, 0, 0);

        const point = getBasePosition(startX, startY);

        brushCtx.beginPath();
        brushCtx.moveTo(point.x, point.y);

        brushCtx.lineWidth =
            currentTool === "brush" ? brushSize : brushSize * 3;

        brushCtx.lineCap = "round";
        brushCtx.lineJoin = "round";

        if (currentTool === "brush") {
            brushCtx.globalCompositeOperation = "source-over";
            brushCtx.strokeStyle = brushColor;
        } else {
            brushCtx.globalCompositeOperation = "destination-out";
        }

        brushCtx.lineTo(point.x, point.y);
        brushCtx.stroke();

        canvas.setPointerCapture(event.pointerId);
        renderImage();
    }
});

canvas.addEventListener("pointermove", event => {
    if (!imageLoaded) return;

    if (isPanning && currentTool === "pan") {
        panX += event.clientX - lastX;
        panY += event.clientY - lastY;

        lastX = event.clientX;
        lastY = event.clientY;

        fitCanvasToWorkspace();
        return;
    }

    const position = getCanvasPosition(event);

    if (isSelecting && currentTool === "crop") {
        cropSelection = calculateCropSelection(
            startX,
            startY,
            position.x,
            position.y
        );

        $("applyCrop").disabled =
            cropSelection.width < 2 || cropSelection.height < 2;

        renderImage();
    }

    if (isDrawing && (currentTool === "brush" || currentTool === "eraser")) {
        const point = getBasePosition(position.x, position.y);

        brushCtx.lineTo(point.x, point.y);
        brushCtx.stroke();

        renderImage();
    }
});

function stopDrawing() {
    if (isPanning) {
        isPanning = false;
        canvas.style.cursor = "grab";
    }

    if (isSelecting) {
        isSelecting = false;

        if (cropSelection) {
            $("applyCrop").disabled =
                cropSelection.width < 2 || cropSelection.height < 2;
        }
    }

    if (isDrawing) {
        isDrawing = false;

        brushCtx.globalCompositeOperation = "source-over";
        brushCtx.closePath();

        saveHistory(
            currentTool === "brush" ? "Brush applied" : "Eraser applied"
        );
    }

    if (imageLoaded) renderImage();
}

canvas.addEventListener("pointerup", stopDrawing);
canvas.addEventListener("pointercancel", stopDrawing);
canvas.addEventListener("lostpointercapture", stopDrawing);

/* HISTORY */

function saveHistory(action) {
    if (!imageLoaded) return;

    history = history.slice(0, historyIndex + 1);

    history.push({
        image: baseCanvas.toDataURL("image/png"),
        brush: brushCanvas.toDataURL("image/png"),
        adjustments: { ...adjustments },
        rotation: settings.rotation,
        flipX: settings.flipX,
        flipY: settings.flipY,
        action
    });

    if (history.length > MAX_HISTORY) {
        history.shift();
    }

    historyIndex = history.length - 1;

    updateHistory();
}

function restoreHistory(index) {
    if (index < 0 || index >= history.length) return;

    const state = history[index];

    const baseImage = new Image();
    const brushImage = new Image();

    Promise.all([
        new Promise((resolve, reject) => {
            baseImage.onload = resolve;
            baseImage.onerror = reject;
            baseImage.src = state.image;
        }),
        new Promise((resolve, reject) => {
            brushImage.onload = resolve;
            brushImage.onerror = reject;
            brushImage.src = state.brush;
        })
    ]).then(() => {
        baseCanvas.width = baseImage.width;
        baseCanvas.height = baseImage.height;

        brushCanvas.width = brushImage.width;
        brushCanvas.height = brushImage.height;

        baseCtx.clearRect(0, 0, baseCanvas.width, baseCanvas.height);
        brushCtx.clearRect(0, 0, brushCanvas.width, brushCanvas.height);

        baseCtx.drawImage(baseImage, 0, 0);
        brushCtx.drawImage(brushImage, 0, 0);

        adjustments = { ...state.adjustments };

        settings.rotation = state.rotation;
        settings.flipX = state.flipX;
        settings.flipY = state.flipY;

        historyIndex = index;

        previewFilter = null;

        document.querySelectorAll('input[type="range"]:not(#brushSize)').forEach(input => {
            input.value = adjustments[input.id];
            $(input.id + "Value").textContent = adjustments[input.id];
        });

        cancelOperation(false);

        updateFilterUI();
        updateResizeFields();

        renderImage();
        updateHistory();

    }).catch(error => {
        console.error(error);
        alert("Unable to restore editing history.");
    });
}

function updateHistory() {
    const list = $("historyList");

    list.innerHTML = "";

    history.forEach((item, index) => {
        const entry = document.createElement("div");

        entry.className = "history-entry";

        if (index === historyIndex) {
            entry.classList.add("active");
        }

        const dot = document.createElement("span");
        dot.className = "history-dot";

        const label = document.createElement("span");
        label.textContent = item.action;

        entry.append(dot, label);

        entry.addEventListener("click", () => {
            if (index !== historyIndex) {
                restoreHistory(index);
            }
        });

        list.appendChild(entry);
    });

    const active = list.querySelector(".history-entry.active");

    if (active) {
        active.scrollIntoView({ block: "nearest" });
    }

    $("undoBtn").disabled = historyIndex <= 0;
    $("redoBtn").disabled = historyIndex >= history.length - 1;
}

$("undoBtn").addEventListener("click", () => {
    if (historyIndex > 0) {
        restoreHistory(historyIndex - 1);
    }
});

$("redoBtn").addEventListener("click", () => {
    if (historyIndex < history.length - 1) {
        restoreHistory(historyIndex + 1);
    }
});

/* RESET */

$("resetBtn").addEventListener("click", () => {
    if (!imageLoaded) {
        alert("Please upload an image first.");
        return;
    }

    if (!confirm("Reset all edits and restore the original image?")) return;

    cancelOperation(false);

    baseCanvas.width = originalImage.naturalWidth;
    baseCanvas.height = originalImage.naturalHeight;

    baseCtx.clearRect(0, 0, baseCanvas.width, baseCanvas.height);
    baseCtx.drawImage(originalImage, 0, 0);

    brushCanvas.width = baseCanvas.width;
    brushCanvas.height = baseCanvas.height;

    brushCtx.clearRect(0, 0, brushCanvas.width, brushCanvas.height);

    adjustments = {
        brightness: 0,
        contrast: 10,
        saturation: 0,
        exposure: 0,
        highlights: 0,
        shadows: 0
    };

    settings = {
        rotation: 0,
        flipX: false,
        flipY: false
    };

    previewFilter = null;
    currentTool = "crop";

    document.querySelectorAll('input[type="range"]:not(#brushSize)').forEach(input => {
        const value = input.id === "contrast" ? 10 : 0;

        input.value = value;
        $(input.id + "Value").textContent = value;
    });

    zoom = 100;
    panX = 0;
    panY = 0;

    isOriginalView = false;

    $("originalLarge").style.display = "none";
    canvas.style.display = "block";

    $("editedBtn").classList.add("selected");
    $("originalBtn").classList.remove("selected");

    updateFilterUI();
    updateResizeFields();

    setActiveTool(document.querySelector('[data-tool="crop"]'));

    saveHistory("Reset to original");
    renderImage();
});

/* ORIGINAL AND EDITED PREVIEW */

$("originalBtn").addEventListener("click", () => {
    if (!imageLoaded) return;

    cancelOperation(false);

    previewFilter = null;
    updateFilterUI();

    isOriginalView = true;

    $("originalBtn").classList.add("selected");
    $("editedBtn").classList.remove("selected");

    canvas.style.display = "none";

    const preview = $("originalLarge");

    preview.src = originalImage.src;
    preview.style.display = "block";
});

$("editedBtn").addEventListener("click", () => {
    if (!imageLoaded) return;

    isOriginalView = false;

    $("editedBtn").classList.add("selected");
    $("originalBtn").classList.remove("selected");

    $("originalLarge").style.display = "none";
    canvas.style.display = "block";

    renderImage();
});

/* EXPORT */

$("exportImage").addEventListener("click", () => {
    if (!imageLoaded) {
        alert("Please upload an image first.");
        return;
    }

    try {
        const output = document.createElement("canvas");

        renderImage(output);

        output.toBlob(blob => {
            if (!blob) {
                alert("Unable to export image.");
                return;
            }

            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");

            link.href = url;
            link.download = "vectra-edited-image.png";

            document.body.appendChild(link);
            link.click();
            link.remove();

            setTimeout(() => URL.revokeObjectURL(url), 1000);

        }, "image/png");

    } catch (error) {
        console.error(error);
        alert("Unable to export this image.");
    }
});

/* WINDOW RESIZE */

window.addEventListener("resize", () => {
    if (imageLoaded && !isOriginalView) {
        requestAnimationFrame(fitCanvasToWorkspace);
    }
});

setActiveTool(document.querySelector('[data-tool="crop"]'));

});





// backed started -------------- // backend started


async function createProject(file, projectName = "Untitled Project") {

    const formData = new FormData();

    formData.append("image", file);
    formData.append("name", projectName);

    const response = await fetch("/api/projects", {
        method: "POST",
        body: formData
    });

    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.error);
    }

    return result;
}




const fileInput = document.getElementById("imageUpload");

fileInput.addEventListener("change", async function () {

    const file = this.files[0];

    if (!file) return;

    try {

        const project = await createProject(file, "My First Project");

        console.log(project);

        alert("Project created successfully!");

    } catch (error) {

        alert(error.message);

    }

});




async function saveProject(projectId, canvas, editData = {}) {

    const blob = await new Promise(resolve => {
        canvas.toBlob(resolve, "image/png");
    });

    if (!blob) {
        throw new Error("Unable to export canvas");
    }

    const formData = new FormData();

    formData.append("image", blob, "edited.png");

    formData.append(
        "edit_data",
        JSON.stringify(editData)
    );

    const response = await fetch(
        `/api/projects/${projectId}/save`,
        {
            method: "POST",
            body: formData
        }
    );

    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.error);
    }

    return result;
}



async function getProjects() {

    const response = await fetch("/api/projects");

    if (!response.ok) {
        throw new Error("Unable to load projects");
    }

    return await response.json();
}




async function openProject(projectId) {

    const response = await fetch(
        `/api/projects/${projectId}`
    );

    const project = await response.json();

    if (!response.ok) {
        throw new Error(project.error);
    }

    const imageUrl = project.edited_url || project.original_url;

    return {
        project,
        imageUrl
    };
}


async function renameProject(projectId, newName) {

    const response = await fetch(
        `/api/projects/${projectId}`,
        {
            method: "PUT",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                name: newName
            })
        }
    );

    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.error);
    }

    return result;
}



async function deleteProject(projectId) {

    const response = await fetch(
        `/api/projects/${projectId}`,
        {
            method: "DELETE"
        }
    );

    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.error);
    }

    return result;
}





