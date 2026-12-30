// 图片压缩、实况图解析
function readDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
    });
}

function draw(source: CanvasImageSource, w: number, h: number, max: number, square: boolean): string {
    const side = Math.min(w, h);
    const sw = square ? side : w, sh = square ? side : h;
    const scale = Math.min(1, max / Math.max(sw, sh));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(sw * scale);
    canvas.height = Math.round(sh * scale);
    canvas.getContext("2d")!.drawImage(source, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
}

export async function compressImage(file: Blob, max = 1600, square = false): Promise<string> {
    const src = await readDataUrl(file);
    if (file.type === "image/gif" && !square) return src;
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(draw(img, img.width, img.height, max, square));
        img.onerror = () => reject(new Error("无法读取照片，请换一张试试"));
        img.src = src;
    });
}

export type PickedPhoto = { image: string; video?: Blob; audio?: Blob };
