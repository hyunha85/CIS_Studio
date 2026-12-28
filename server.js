const express = require("express");
const path = require("path");
const fs = require("fs/promises");
const { createWriteStream } = require("fs");
const JSZip = require("jszip");
const { pipeline } = require("stream/promises");
const { restoreEmbeddedMedia, warmMediaIndex } = require("./pptx-media");
const automizerModule = require("pptx-automizer");

const Automizer = automizerModule.default || automizerModule;
const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const PUBLIC_FONT_DIR = path.join(PUBLIC_DIR, "fonts");
const TEMPLATE_DIR = path.join(ROOT, "templates");
const THUMBNAIL_DIR = path.join(PUBLIC_DIR, "thumbnail");
const OUTPUT_DIR = path.join(ROOT, "output");
const FONT_DIR = path.join(ROOT, "fonts");
// 전체본 PPT와 기존 폰트를 묶은 ZIP은 output에 보관해 재사용합니다.
const FULL_SOURCE_FILE = path.join(ROOT, "downloads", "CIS-full.pptx");
const FULL_DOWNLOAD_FILE = path.join(OUTPUT_DIR, "CIS-full.zip");
let fullDownloadSignature = null;
let fullDownloadBuild = null;
const COVER_FILE = "2027 CIS 표지.pptx";
const COVER_SOURCE = "__cis_cover_2027__";
const categories = require("./public/categories.js");
const topicById = new Map(
  categories.flatMap(category => category.children).map(topic => [topic.id, topic])
);

app.use(express.json({ limit: "10kb" }));
app.use(express.static(PUBLIC_DIR));

function isMissing(error) {
  return error && error.code === "ENOENT";
}

// 사용자가 화면에 보이는 한글 주제명으로 파일을 만들 수 있도록
// 공백과 기호는 무시하고 글자·숫자만 비교합니다. (Windows 금지 문자인 ? 등 허용)
function normalizeName(value) {
  return String(value).normalize("NFC").toLocaleLowerCase("ko-KR").replace(/[^\p{L}\p{N}]/gu, "");
}

async function listNames(folder) {
  try {
    return await fs.readdir(folder);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

// ID, 표시 이름, 등록된 별칭 순서로 파일명과 폴더명을 찾습니다.
function findTopicName(names, topic, isPptx = false) {
  const candidates = [topic.id, topic.name, ...(topic.aliases || [])];
  for (const candidate of candidates) {
    const match = names.find(name => {
      const stem = isPptx ? path.basename(name, path.extname(name)) : name;
      return normalizeName(stem) === normalizeName(candidate);
    });
    if (match) return match;
  }
  return null;
}

async function findPptxFile(topic) {
  const names = (await listNames(TEMPLATE_DIR)).filter(name => /\.pptx$/i.test(name));
  return findTopicName(names, topic, true);
}

async function findThumbnailFolder(topic) {
  const names = await listNames(THUMBNAIL_DIR);
  return findTopicName(names, topic);
}

async function getFontFiles() {
  const filesByName = new Map();
  for (const folder of [PUBLIC_FONT_DIR, FONT_DIR]) {
    const names = await listNames(folder);
    for (const name of names) {
      if (/\.(ttf|otf|ttc)$/i.test(name)) {
        // 같은 이름이 두 곳에 있으면 프로젝트 최상위 fonts 폴더를 우선합니다.
        filesByName.set(name, path.join(folder, name));
      }
    }
  }
  return [...filesByName.entries()].map(([name, filePath]) => ({ name, filePath }));
}

// 선택본과 전체본에 같은 폰트 구성 및 설치 안내를 사용합니다.
async function createDownloadBundle(pptName, ppt, fontFiles) {
  const bundle = new JSZip();
  // PPTX는 이미 ZIP 형식이므로 다시 압축하지 않습니다.
  bundle.file(pptName, ppt, { compression: "STORE" });
  const fonts = bundle.folder("폰트");
  for (const font of fontFiles) {
    fonts.file(font.name, await fs.readFile(font.filePath), { compression: "STORE" });
  }
  fonts.file("설치방법.txt", "1. ZIP 압축을 풉니다.\n2. 글꼴 파일을 우클릭하고 설치를 선택합니다.\n3. PowerPoint를 다시 엽니다.\n");
  return bundle;
}

async function getFullDownloadSources() {
  const fontFiles = (await getFontFiles()).sort((a, b) => a.name.localeCompare(b.name));
  if (!fontFiles.length) throw new Error("폰트 파일이 없습니다.");
  const files = [FULL_SOURCE_FILE, ...fontFiles.map(font => font.filePath)];
  const signature = [];
  for (const file of files) {
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw new Error("전체본 PPT 또는 폰트 파일을 확인해 주세요.");
    signature.push([file, stat.size, stat.mtimeMs, stat.ctimeMs]);
  }
  return { fontFiles, signature: JSON.stringify(signature) };
}

async function getFullDownloadFile() {
  // 동시 요청과 시작 시 사전 생성이 겹쳐도 ZIP은 한 번만 생성합니다.
  if (fullDownloadBuild) return fullDownloadBuild;
  fullDownloadBuild = (async () => {
    const source = await getFullDownloadSources();
    if (source.signature === fullDownloadSignature) {
      try {
        await fs.access(FULL_DOWNLOAD_FILE);
        return FULL_DOWNLOAD_FILE;
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
    }
    await fs.mkdir(OUTPUT_DIR, { recursive: true });
    const jobDir = await fs.mkdtemp(path.join(OUTPUT_DIR, "full-build-"));
    try {
      const bundle = await createDownloadBundle(
        "2027 인카금융서비스 CIS 전체본.pptx",
        await fs.readFile(FULL_SOURCE_FILE), source.fontFiles
      );
      const temporaryZip = path.join(jobDir, "CIS-full.zip");
      await pipeline(
        bundle.generateNodeStream({ streamFiles: true, compression: "STORE" }),
        createWriteStream(temporaryZip)
      );
      // 생성 도중 원본이 교체되면 혼합된 ZIP을 배포하지 않습니다.
      if ((await getFullDownloadSources()).signature !== source.signature) {
        throw new Error("전체본 자료가 변경되었습니다. 다시 시도해 주세요.");
      }
      await fs.rename(temporaryZip, FULL_DOWNLOAD_FILE);
      fullDownloadSignature = source.signature;
      return FULL_DOWNLOAD_FILE;
    } finally {
      await fs.rm(jobDir, { recursive: true, force: true }).catch(console.error);
    }
  })();
  try {
    return await fullDownloadBuild;
  } finally {
    fullDownloadBuild = null;
  }
}

async function getCatalog() {
  const slides = [];
  const availableTopicIds = new Set();
  const topicFiles = {};
  const thumbnailNamePattern = /^(?:(?:slide[-_ ]?|슬라이드\s*)?)(\d+)\.(png|jpe?g|webp)$/i;

  for (const category of categories) {
    for (const topic of category.children) {
      const pptxFile = await findPptxFile(topic);
      const thumbnailFolderName = await findThumbnailFolder(topic);
      if (!pptxFile || !thumbnailFolderName) {
        console.warn(`[자료 없음] ${topic.name} / PPT: ${pptxFile || "없음"} / 썸네일: ${thumbnailFolderName || "없음"}`);
        continue;
      }
      const thumbnailFolder = path.join(THUMBNAIL_DIR, thumbnailFolderName);
      const fileNames = await listNames(thumbnailFolder);

      const images = fileNames
        .map(name => {
          const match = name.match(thumbnailNamePattern);
          return match ? { name, number: Number(match[1]) } : null;
        })
        .filter(Boolean)
        .sort((a, b) => a.number - b.number);

      if (images.length === 0) continue;
      availableTopicIds.add(topic.id);
      topicFiles[topic.id] = { pptxFile, thumbnailFolderName };

      for (const image of images) {
        const numberLabel = String(image.number).padStart(2, "0");
        slides.push({
          id: `${topic.id}--${numberLabel}`,
          title: `${topic.name} ${image.number}`,
          thumbnail: `/thumbnail/${encodeURIComponent(thumbnailFolderName)}/${encodeURIComponent(image.name)}`,
          topicIds: [topic.id],
          source: topic.id,
          number: image.number,
          searchText: topic.name,
        });
      }
    }
  }

  return { slides, availableTopicIds: [...availableTopicIds], topicFiles };
}

app.get("/api/health", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ ready: true, message: "CIS 서버가 정상 작동합니다." });
});

app.get("/api/catalog", async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    const catalog = await getCatalog();
    res.json({ slides: catalog.slides, availableTopicIds: catalog.availableTopicIds });
  } catch (error) {
    console.error("주제 자료 확인 오류:", error);
    res.status(500).json({ message: "주제 자료를 불러오지 못했습니다." });
  }
});

app.get("/api/download/full", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const fullZip = await getFullDownloadFile();
    res.download(fullZip, "2027 인카금융서비스 CIS 전체본.zip", error => {
      if (!error) return;
      if (res.headersSent) { res.destroy(); return; }
      res.status(isMissing(error) ? 404 : 500).json({ message: "전체본 다운로드에 실패했습니다." });
    });
  } catch (error) {
    res.status(isMissing(error) ? 404 : 500).json({ message: "전체본 파일을 불러오지 못했습니다." });
  }
});

app.post("/api/download", async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 ||
      ids.some(id => typeof id !== "string") || new Set(ids).size !== ids.length) {
    return res.status(400).json({ message: "슬라이드를 1개 이상 올바르게 선택해 주세요." });
  }

  let jobDir;
  try {
    const catalog = await getCatalog();
    const slideById = new Map(catalog.slides.map(slide => [slide.id, slide]));
    if (ids.some(id => !slideById.has(id))) {
      return res.status(400).json({ message: "선택한 자료를 찾을 수 없습니다. 페이지를 새로고침해 주세요." });
    }

    const selected = ids.map(id => slideById.get(id));
    const selectedTopicIds = [...new Set(selected.map(slide => slide.source))];
    if (selectedTopicIds.some(id => !topicById.has(id))) {
      return res.status(400).json({ message: "등록되지 않은 주제가 포함되어 있습니다." });
    }

    await fs.mkdir(OUTPUT_DIR, { recursive: true });
    jobDir = await fs.mkdtemp(path.join(OUTPUT_DIR, "download-"));

    const automizer = new Automizer({
      templateDir: TEMPLATE_DIR,
      outputDir: jobDir,
      removeExistingSlides: true,
      autoImportSlideMasters: true,
      cleanup: false,
    });

    const rootTopicId = selected[0].source;
    let presentation = automizer.loadRoot(catalog.topicFiles[rootTopicId].pptxFile);
    for (const topicId of selectedTopicIds) {
      presentation = presentation.load(catalog.topicFiles[topicId].pptxFile, topicId);
    }

    // 표지는 실제 PPT 파일의 첫 장을 사용합니다. 파일 교체 시 이름을 유지하세요.
    const coverPath = path.join(TEMPLATE_DIR, COVER_FILE);
    if (!(await fs.stat(coverPath)).isFile()) throw new Error("2027 CIS 표지 PPT가 없습니다.");
    presentation = presentation.load(COVER_FILE, COVER_SOURCE);
    presentation.addSlide(COVER_SOURCE, 1);

    for (const slide of selected) {
      presentation.addSlide(slide.source, slide.number);
    }

    const pptName = "2027 인카금융서비스 CIS.pptx";
    await presentation.write(pptName);
    const sourceSlides = [
      { filePath: coverPath, number: 1 },
      ...selected.map(slide => ({
        filePath: path.join(TEMPLATE_DIR, catalog.topicFiles[slide.source].pptxFile),
        number: slide.number,
      })),
    ];
    const ppt = await restoreEmbeddedMedia(
      await fs.readFile(path.join(jobDir, pptName)), sourceSlides
    );
    const fontFiles = await getFontFiles();
    if (!fontFiles.length) throw new Error("폰트 파일이 없습니다.");
    const bundle = await createDownloadBundle(pptName, ppt, fontFiles);
    res.type("application/zip").attachment("2027 인카금융서비스 CIS.zip");
    await pipeline(bundle.generateNodeStream({ streamFiles: true, compression: "STORE" }), res);
    await fs.rm(jobDir, { recursive: true, force: true }).catch(console.error);
    jobDir = null;
  } catch (error) {
    console.error("CIS 다운로드 생성 오류:", error);
    if (jobDir) await fs.rm(jobDir, { recursive: true, force: true }).catch(console.error);
    if (res.headersSent) { res.destroy(); return; }
    if (!res.headersSent) {
      res.status(500).json({
        message: "CIS PPT 생성에 실패했습니다. 주제별 PPT와 썸네일 파일 구성을 확인해 주세요.",
      });
    }
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`CIS STUDIO 서버가 ${PORT}번 포트에서 실행 중입니다.`);
  startKeepAlive();
  getFullDownloadFile().catch(error => {
    if (!isMissing(error)) console.warn("전체본 ZIP 사전 생성 실패:", error.message);
  });
  warmMediaIndex(TEMPLATE_DIR).catch(error => {
    console.warn("PPT 영상 사전 검사 시작 실패:", error.message);
  });
});

// Render 무료 플랜은 15분 동안 접속이 없으면 서버를 재우고,
// 다음 방문자에게 "깨어나는 중" 대기 화면을 보여 줍니다.
// 서버가 켜져 있는 동안 10분마다 자기 공개 주소로 접속해 잠들지 않게 합니다.
// RENDER_EXTERNAL_URL은 Render가 자동으로 넣어 주는 값이라 로컬·사내 서버에서는 동작하지 않습니다.
// 끄려면 Render 환경변수에 KEEP_ALIVE=off 를 추가하세요.
function startKeepAlive() {
  const baseUrl = process.env.RENDER_EXTERNAL_URL;
  if (!baseUrl || process.env.KEEP_ALIVE === "off" || typeof fetch !== "function") return;

  const healthUrl = `${baseUrl.replace(/\/$/, "")}/api/health`;
  const TEN_MINUTES = 10 * 60 * 1000;
  setInterval(() => {
    fetch(healthUrl, { cache: "no-store" }).catch(error => {
      console.warn("keep-alive 요청 실패:", error.message);
    });
  }, TEN_MINUTES);
  console.log(`keep-alive 사용: 10분마다 ${healthUrl} 호출`);
}
