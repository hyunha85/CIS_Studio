const JSZip = require("jszip");
const { DOMParser, XMLSerializer } = require("@xmldom/xmldom");
const fs = require("fs/promises");
const path = require("path").posix;
const { createHash } = require("crypto");

const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const OFFICE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CT_NS = "http://schemas.openxmlformats.org/package/2006/content-types";
const mediaTypes = new Set([
  OFFICE_REL + "/video", OFFICE_REL + "/audio",
  "http://schemas.microsoft.com/office/2007/relationships/media",
]);
function parse(xml) {
  return new DOMParser({ onError: (level, message) => {
    if (level === "fatalError") throw new Error(message);
  }}).parseFromString(xml, "application/xml");
}
function serialize(doc) { return new XMLSerializer().serializeToString(doc); }
function elements(doc, ns, name) { return Array.from(doc.getElementsByTagNameNS(ns, name)); }
function relPath(part) {
  return path.join(path.dirname(part), "_rels", path.basename(part) + ".rels");
}
function targetPath(part, target) {
  const raw = target.split("#")[0];
  const decoded = decodeURI(raw);
  return decoded.startsWith("/") ? decoded.slice(1) : path.normalize(path.join(path.dirname(part), decoded));
}
async function readText(zip, name) {
  const file = zip.file(name);
  if (!file) throw new Error("PPT 내부 항목 누락: " + name);
  return file.async("string");
}
async function relationships(zip, part) {
  const name = relPath(part);
  const doc = parse(zip.file(name) ? await readText(zip, name) :
    '<Relationships xmlns="' + REL_NS + '"/>');
  return { doc, list: elements(doc, REL_NS, "Relationship") };
}
async function slidePaths(zip) {
  const part = "ppt/presentation.xml";
  const doc = parse(await readText(zip, part));
  const rels = await relationships(zip, part);
  const byId = new Map(rels.list.map(r => [r.getAttribute("Id"), r.getAttribute("Target")]));
  return elements(doc, "http://schemas.openxmlformats.org/presentationml/2006/main", "sldId")
    .map(s => {
      const target = byId.get(s.getAttributeNS(OFFICE_REL, "id"));
      if (!target) throw new Error("슬라이드 순서 연결 누락");
      return targetPath(part, target);
    });
}
function mediaRels(list) {
  return list.filter(r => mediaTypes.has(r.getAttribute("Type")) &&
    r.getAttribute("TargetMode") !== "External");
}
async function contentType(zip, part) {
  const doc = parse(await readText(zip, "[Content_Types].xml"));
  const override = elements(doc, CT_NS, "Override").find(x => x.getAttribute("PartName") === "/" + part);
  if (override) return override.getAttribute("ContentType");
  const ext = path.extname(part).slice(1).toLowerCase();
  return elements(doc, CT_NS, "Default").find(x => x.getAttribute("Extension").toLowerCase() === ext)?.getAttribute("ContentType");
}

// 원본 파일이 바뀌면 슬라이드별 영상 정보를 다시 계산한다.
const mediaIndexes = new Map();
function fileSignature(stat) {
  return [stat.size, stat.mtimeMs, stat.ctimeMs].join(":");
}

async function getMediaIndex(file) {
  const signature = fileSignature(await fs.stat(file));
  const cached = mediaIndexes.get(file);
  if (cached?.signature === signature) return cached.promise;

  const entry = { signature, promise: null };
  entry.promise = (async () => {
    const zip = await JSZip.loadAsync(await fs.readFile(file));
    const slides = await slidePaths(zip);
    const hasMedia = [];
    for (const part of slides) {
      hasMedia.push(mediaRels((await relationships(zip, part)).list).length > 0);
    }
    if (fileSignature(await fs.stat(file)) !== signature) {
      throw new Error("검사 중 원본 PPT가 변경되었습니다.");
    }
    return hasMedia;
  })();
  mediaIndexes.set(file, entry);
  try {
    return await entry.promise;
  } catch (error) {
    if (mediaIndexes.get(file) === entry) mediaIndexes.delete(file);
    throw error;
  }
}

// 서버 시작 후 순차 검사한다. 실패한 파일은 다운로드 시 기존 검사로 처리한다.
async function warmMediaIndex(folder) {
  const entries = await fs.readdir(folder, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !/\.pptx$/i.test(entry.name)) continue;
    try {
      await getMediaIndex(path.join(folder, entry.name));
    } catch (error) {
      console.warn("PPT 영상 사전 검사 실패:", entry.name, error.message);
    }
  }
}

// 병합 시 원본 PPT에서 따라온 구역 정보만 제거한다.
async function removeSlideSections(out) {
  const part = "ppt/presentation.xml";
  const pns = "http://schemas.openxmlformats.org/presentationml/2006/main";
  const sns = "http://schemas.microsoft.com/office/powerpoint/2010/main";
  const uri = "{521415D9-36F7-43E2-AB2F-B90AF26B5E84}";
  const doc = parse(await readText(out, part));
  const root = doc.documentElement;
  const extensions = Array.from(root.childNodes).find(node =>
    node.namespaceURI === pns && node.localName === "extLst");
  if (!extensions) return false;
  const sections = Array.from(extensions.childNodes).filter(ext =>
    ext.nodeType === 1 && (ext.getAttribute("uri") === uri ||
      elements(ext, sns, "sectionLst").length > 0));
  if (!sections.length) return false;
  for (const ext of sections) extensions.removeChild(ext);
  if (!Array.from(extensions.childNodes).some(node => node.nodeType === 1)) {
    root.removeChild(extensions);
  }
  out.file(part, serialize(doc));
  return true;
}

// 출력 순서와 동일한 원본 목록으로 영상 데이터를 복원한다.
async function restoreEmbeddedMedia(outputBuffer, sources) {
  const out = await JSZip.loadAsync(outputBuffer);
  const outSlides = await slidePaths(out);
  if (outSlides.length !== sources.length) throw new Error("병합 슬라이드 수가 예상과 다릅니다.");
  const cache = new Map();
  const requestIndexes = new Map();
  const copied = new Set();
  const mediaCache = new Map();
  let ct;
  const loadSource = async file => {
    if (!cache.has(file)) {
      const zip = await JSZip.loadAsync(await fs.readFile(file));
      cache.set(file, { zip, slides: await slidePaths(zip) });
    }
    return cache.get(file);
  };
  for (let i = 0; i < sources.length; i++) {
    const source = sources[i];
    const dest = await relationships(out, outSlides[i]);
    const dr = mediaRels(dest.list);
    if (!requestIndexes.has(source.filePath)) {
      // 사전 검사 실패 시 기존 원본 검사 경로를 사용한다.
      requestIndexes.set(source.filePath, getMediaIndex(source.filePath).catch(error => {
        console.warn("PPT 영상 정보 확인 실패, 원본 검사로 전환:", error.message);
        return null;
      }));
    }
    const index = await requestIndexes.get(source.filePath);
    const slideIndex = source.number - 1;
    if (index && Number.isInteger(slideIndex) && index[slideIndex] === false && !dr.length) continue;

    const src = await loadSource(source.filePath);
    const srcPart = src.slides[slideIndex];
    if (!srcPart) throw new Error("원본 슬라이드 번호 오류: " + source.number);
    const sr = mediaRels((await relationships(src.zip, srcPart)).list);
    if (!sr.length && !dr.length) continue;
    if (!sr.length || !dr.length) throw new Error("영상 관계가 누락된 슬라이드: " + (i + 1));
    // 영상 관계를 수정할 때만 콘텐츠 형식 문서를 준비한다.
    if (!ct) ct = parse(await readText(out, "[Content_Types].xml"));
    const used = new Set();
    for (const rel of dr) {
      const type = rel.getAttribute("Type");
      const matches = sr.filter(r => r.getAttribute("Type") === type);
      const original = matches.find(r => r.getAttribute("Id") === rel.getAttribute("Id")) ||
        (matches.length === 1 ? matches[0] : null);
      if (!original) throw new Error("영상 연결을 식별할 수 없습니다. 슬라이드 " + (i + 1));
      used.add(original.getAttribute("Id"));
      const part = targetPath(srcPart, original.getAttribute("Target"));
      const file = src.zip.file(part);
      if (!file) throw new Error("원본 영상 파일 누락: " + part);
      const cacheKey = source.filePath + "|" + part;
      let destPart = mediaCache.get(cacheKey);
      if (!destPart) {
        const bytes = await file.async("nodebuffer");
        const ext = path.extname(part).toLowerCase();
        const hash = createHash("sha256").update(bytes).digest("hex");
        destPart = "ppt/media/cis-" + hash + ext;
        if (!copied.has(destPart)) {
          const mime = await contentType(src.zip, part);
          if (!mime) throw new Error("영상 형식 정보 누락: " + part);
          out.file(destPart, bytes, { compression: "STORE" });
          const override = ct.createElementNS(CT_NS, "Override");
          override.setAttribute("PartName", "/" + destPart);
          override.setAttribute("ContentType", mime);
          ct.documentElement.appendChild(override);
          copied.add(destPart);
        }
        mediaCache.set(cacheKey, destPart);
      }
      rel.setAttribute("Target", path.relative(path.dirname(outSlides[i]), destPart));
    }
    if (used.size !== sr.length) throw new Error("일부 영상 관계가 병합되지 않았습니다. 슬라이드 " + (i + 1));
    out.file(relPath(outSlides[i]), serialize(dest.doc));
  }
  if (ct) out.file("[Content_Types].xml", serialize(ct));
  // 내부 관계가 실제 파일을 가리키는지 검사한다.
  for (const name of Object.keys(out.files)) {
    if (!name.endsWith(".rels")) continue;
    const doc = parse(await readText(out, name));
    const part = name === "_rels/.rels" ? "" :
      path.join(path.dirname(path.dirname(name)), path.basename(name, ".rels"));
    for (const rel of elements(doc, REL_NS, "Relationship")) {
      if (rel.getAttribute("TargetMode") === "External") continue;
      const target = rel.getAttribute("Target");
      if (!target || target.startsWith("#")) continue;
      const resolved = targetPath(part, target);
      if (!out.file(resolved)) throw new Error("PPT 내부 연결 누락: " + resolved);
    }
  }
  const sectionsChanged = await removeSlideSections(out);
  if (!ct && !sectionsChanged) return outputBuffer;
  return out.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 1 } });
}
module.exports = { restoreEmbeddedMedia, warmMediaIndex };
