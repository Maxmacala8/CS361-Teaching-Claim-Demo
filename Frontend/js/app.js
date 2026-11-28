// ใส่ Invoke URL ของ API Gateway
const API = window.APP_CONFIG.apiBase; // ค่าจาก js/config.js (สร้างได้จาก infra/deploy.sh)

const $ = (id) => document.getElementById(id);
// จัดรูปตัวเลข/วันที่ทุกจุดผ่านฟังก์ชันกลาง: บังคับเลขอารบิก (nu-latn) เช่น 1,234
const fmtNum = (n, opts) => Number(n).toLocaleString("th-TH-u-nu-latn", opts);
const fmtDateTime = (d) => new Date(d).toLocaleString("th-TH-u-nu-latn");
const baht = (n) => fmtNum(n) + " บาท";
const escapeHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let types = [];
let globalClaims = [];
let currentEditClaimId = null;
let existingAttachments = [];
let files = [];

const STATUS = {
  DRAFT: "ร่าง", SUBMITTED: "ยื่นแล้ว", VERIFIED: "ตรวจแล้ว",
  APPROVED: "อนุมัติ", PAID: "จ่ายแล้ว", REJECTED: "ไม่อนุมัติ", RETURNED: "ส่งกลับแก้ไข",
};

// ---------- เรียก API (แนบ ID token ทุกครั้ง) ----------
async function api(path, opts) {
  const token = sessionStorage.getItem("id_token");
  const res = await fetch(API + path, {
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    ...opts,
  });
  if (res.status === 401 && path !== "/types") { login(); throw new Error("กรุณาเข้าสู่ระบบ"); }
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "เกิดข้อผิดพลาด");
  return data;
}

// ---------- ประเภทค่าตอบแทน (เปิดดูได้โดยไม่ต้องล็อกอิน) ----------
async function loadTypes() {
  try {
    types = await api("/types");
    const optionsHtml = types.map((t) => `<option value="${escapeHtml(t.typeId)}">${escapeHtml(t.name)}</option>`).join("");
    // ใส่ใน Form ยื่นคำขอ
    $("typeSelect").innerHTML = '<option value="">เลือกประเภท</option>' + optionsHtml;
    
    // 🟢 ใส่ใน Filter รายการคำขอ
    if ($("fType")) {
      $("fType").innerHTML = '<option value="">ทุกประเภท</option>' + optionsHtml;
    }
    // $("typeSelect").innerHTML =
    //   '<option value="">เลือกประเภท</option>' +
    //   types.map((t) => `<option value="${escapeHtml(t.typeId)}">${escapeHtml(t.name)}</option>`).join("");
    $("typeRows").innerHTML = types
      .map((t) => `<tr><td><strong>${escapeHtml(t.name)}</strong></td>
        <td>${escapeHtml(t.roles.join(", "))}</td>
        <td>${escapeHtml((t.requiredDocs || []).join(", ") || "-")}</td>
        <td class="rate">${baht(t.rate)} / ${escapeHtml(t.unit)}</td></tr>`)
      .join("");
  } catch (e) {
    $("typeRows").innerHTML = `<tr><td colspan="4">โหลดข้อมูลไม่ได้: ${escapeHtml(e.message)}</td></tr>`;
  }
}

function preview() {
  const t = types.find((x) => x.typeId === $("typeSelect").value);
  const h = Number($("hours").value);
  $("estimate").textContent =
    t && h > 0 ? `ยอดโดยประมาณ ${baht(t.rate * h)} (ระบบจะคำนวณอีกครั้งตอนยื่น)` : "";
}

// ---------- อัปโหลดไฟล์ผ่าน presigned URL ----------
async function uploadToS3(file, status) {
  const { uploadURL, fileKey } = await api("/get-upload-url", {
    method: "POST",
    body: JSON.stringify({ fileName: file.name, fileType: file.type, status }),
  });
  const res = await fetch(uploadURL, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
  if (!res.ok) throw new Error(`อัปโหลดไฟล์ ${file.name} ไม่สำเร็จ`);
  return fileKey;
}

// ---------- ยื่น / บันทึกร่าง (ไม่ส่ง role: ระบบดูจาก token) ----------
async function submitClaim(status) {
  const msg = $("formMsg");
  msg.className = "msg";
  msg.textContent = "กำลังอัปโหลดเอกสารประกอบ..."; // เปลี่ยนข้อความให้สอดคล้อง
  
  try {
    const uploaded = [];
    
    // 1) อัปโหลดไฟล์ใหม่ขึ้น S3 ก่อน ถ้ามีไฟล์ที่ต้องอัป
    if (files.length > 0) {
      for (const f of files) {
        uploaded.push(await uploadToS3(f, status));
      }
    }

    // 2) จัดเตรียมข้อมูลทั้งหมด พร้อมแนบ key ของไฟล์ส่งไปให้ Lambda บันทึกรอบเดียว
    msg.textContent = "กำลังบันทึกข้อมูล...";
    const body = {
      claimId: currentEditClaimId,
      status,
      claimantName: $("name").value.trim(),
      typeId: $("typeSelect").value,
      course: $("course").value.trim(),
      term: $("term").value,
      date: $("date").value,
      hours: Number($("hours").value),
      attachments: [...existingAttachments, ...uploaded] // รวมไฟล์เก่าและใหม่
    };

    // ส่ง POST request เพื่อบันทึกจริง ไม่ส่ง dryRun แล้ว
    const claim = await api("/claims", { method: "POST", body: JSON.stringify(body) });

    msg.textContent = `บันทึกแล้ว (รหัส ${claim.claimId.slice(0, 8)}) ยอด ${baht(claim.amount)}`;
    msg.classList.add("ok");
    resetForm(false);
    loadClaims();
    
  } catch (e) {
    msg.textContent = e.message;
    msg.classList.add("err");
  }
}

function resetForm(clearMsg = true) {
  ["name", "course", "date", "hours"].forEach((id) => ($(id).value = ""));
  $("typeSelect").value = "";
  currentEditClaimId = null;
  existingAttachments = [];
  files = [];
  $("btnCancel").hidden = true;
  $("estimate").textContent = "";
  if (clearMsg) $("formMsg").textContent = "";
  renderFiles();
  renderExistingFiles();
}

// ---------- ชื่อไฟล์ / ไอคอน ----------
const UUID_PREFIX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i;
const getRealFileName = (key) => key.split("/").pop().replace(UUID_PREFIX, "");

const ICONS = {
  pdf: "pdf.png", doc: "word.png", docx: "word.png", txt: "word.png",
  xls: "sheets.png", xlsx: "sheets.png", csv: "sheets.png", ppt: "folder.png", pptx: "folder.png",
  jpg: "jpg.png", jpeg: "jpeg.png", png: "png.png", mp4: "mp4.png", mov: "mov.png",
};
function getFileIcon(name) {
  const ext = name.split(".").pop().toLowerCase();
  return `<img src="png/icon/${ICONS[ext] || "question-mark.png"}" alt="${escapeHtml(ext)}" class="file-icon">`;
}

// ---------- รายการคำขอ ----------
async function loadClaims() {
  const q = new URLSearchParams();
  if ($("fTerm") && $("fTerm").value) q.set("term", $("fTerm").value);
  if ($("fStatus") && $("fStatus").value) q.set("status", $("fStatus").value);

  try {
    let rows = await api("/claims?" + q);

    // กรองประเภทคำขอฝั่ง Client (กรณีเลือกระบุ fType)
    const selectedType = $("fType") ? $("fType").value : "";
    if (selectedType) {
      rows = rows.filter((c) => String(c.typeId) === String(selectedType));
    }

    globalClaims = rows;

    const tbody = $("claimRows");
    if (tbody) {
      tbody.innerHTML = rows.length
        ? rows.map(claimRow).join("")
        : '<tr><td colspan="10" style="text-align:center;">ยังไม่มีคำขอ</td></tr>';
    }
  } catch (e) {
    if ($("claimRows")) {
      $("claimRows").innerHTML = `<tr><td colspan="10">โหลดข้อมูลไม่ได้: ${escapeHtml(e.message)}</td></tr>`;
    }
  }
}

function claimRow(c) {
  const fileLinks = (c.attachments || []).map((key) => {
    const name = getRealFileName(key);
    const short = name.length > 20 ? name.slice(0, 15) + "..." + name.split(".").pop() : name;
    return `<a href="#" class="file-link" data-act="open" data-id="${c.claimId}" data-key="${escapeHtml(key)}" title="${escapeHtml(name)}">
      ${getFileIcon(name)}<span>${escapeHtml(short)}</span></a>`;
  }).join("") || "-";

  const mine = ME && c.ownerSub === ME.sub;
  const editable = mine && ["DRAFT", "RETURNED"].includes(c.status);
  // เช็กว่าเป็น Administrator หรือไม่ (ดึงฟังก์ชัน hasRole มาจาก auth.js)
  const isAdmin = typeof hasRole === 'function' ? hasRole("Administrators") : false;
  // แสดงปุ่มโอนเงินเมื่อเป็น Admin และสถานะคือ APPROVED
  const canPay = isAdmin && c.status === "APPROVED"; 

  const actions =
    (editable
      ? `<button class="icon-btn" data-act="edit" data-id="${c.claimId}" title="แก้ไข">✏️</button>
         <button class="icon-btn" data-act="delete" data-id="${c.claimId}" title="ลบ">🗑️</button>` : "") +
    (c.status !== "DRAFT"
      ? `<button class="btn small ghost" data-act="history" data-id="${c.claimId}">ประวัติ</button>` : "") +
    (canPay
      ? `<button class="btn small" data-act="pay" data-id="${c.claimId}" style="background-color: #2e7d32; color: white;">โอนเงิน</button>` : "");

  return `<tr>
    <td>${c.claimId.slice(0, 8)}</td><td>${escapeHtml(c.claimantName)}</td><td>${escapeHtml(c.typeName)}</td>
    <td>${escapeHtml(c.course)}</td><td>${escapeHtml(c.term)}</td><td>${fmtNum(c.hours)}</td>
    <td class="rate">${baht(c.amount)}</td>
    <td><span class="status ${c.status}">${STATUS[c.status] || c.status}</span></td>
    <td>${fileLinks}</td><td>${actions || "-"}</td></tr>`;
}

$("claimRows").addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  e.preventDefault();
  const { act, id, key } = el.dataset;
  if (act === "open") openFile(id, key);
  else if (act === "edit") editClaim(id);
  else if (act === "delete") deleteClaim(id);
  else if (act === "history") showHistory(id);
  else if (act === "pay") openPaymentModal(id);
});

// ---------- เปิดไฟล์ (Lambda ตรวจสิทธิ์จาก claimId + fileKey) ----------
async function openFile(claimId, fileKey) {
  try {
    const res = await api("/get-download-url", { method: "POST", body: JSON.stringify({ claimId, fileKey }) });
    if (res.downloadURL) window.open(res.downloadURL, "_blank");
  } catch (e) {
    alert("ไม่สามารถเปิดไฟล์ได้: " + e.message);
  }
}

// ---------- แก้ไข / ลบ ----------
function editClaim(claimId) {
  const c = globalClaims.find((x) => x.claimId === claimId);
  if (!c || !["DRAFT", "RETURNED"].includes(c.status)) return;
  currentEditClaimId = claimId;
  existingAttachments = [...(c.attachments || [])];
  files = [];
  renderFiles();
  renderExistingFiles();
  $("name").value = c.claimantName;
  $("typeSelect").value = c.typeId;
  $("course").value = c.course;
  $("term").value = c.term;
  $("date").value = c.date;
  $("hours").value = c.hours;
  $("btnCancel").hidden = false;
  preview();
  $("claim").scrollIntoView({ behavior: "smooth" });
}

async function deleteClaim(claimId) {
  if (!confirm("ต้องการลบคำขอนี้ทิ้งหรือไม่?")) return;
  try {
    await api("/claims", { method: "DELETE", body: JSON.stringify({ claimId }) });
    loadClaims();
  } catch (e) {
    alert("ไม่สามารถลบข้อมูลได้: " + e.message);
  }
}

// ---------- ไฟล์แนบในฟอร์ม ----------
const MAX_FILES = 5;
const MAX_SIZE = 100 * 1024 * 1024;
const ALLOWED = ["pdf","doc","docx","xls","xlsx","ppt","pptx","txt","csv","jpg","jpeg","png","gif","webp","mp4","mov","webm","avi","mkv"];

const formatSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB");

$("addBtn").onclick = () => $("file").click();

$("file").addEventListener("change", () => {
  const errors = [];
  for (const f of $("file").files) {
    const ext = f.name.split(".").pop().toLowerCase();
    if (existingAttachments.length + files.length >= MAX_FILES) errors.push(`เพิ่ม "${f.name}" ไม่ได้: ครบ ${MAX_FILES} ไฟล์แล้ว`);
    else if (!ALLOWED.includes(ext)) errors.push(`เพิ่ม "${f.name}" ไม่ได้: ไม่รองรับไฟล์ .${ext}`);
    else if (f.size > MAX_SIZE) errors.push(`เพิ่ม "${f.name}" ไม่ได้: ขนาด ${formatSize(f.size)} เกิน 100MB`);
    else if (files.some((x) => x.name === f.name && x.size === f.size && x.lastModified === f.lastModified))
      errors.push(`เพิ่ม "${f.name}" ไม่ได้: เลือกไฟล์นี้ไปแล้ว`);
    else files.push(f);
  }
  $("error").innerHTML = errors.map(escapeHtml).join("<br>");
  $("file").value = "";
  renderFiles();
});

function fileItem(label, onRemove, extraClass = "") {
  const li = document.createElement("li");
  li.className = "file-item " + extraClass;
  li.innerHTML = `<span>${label}</span>`;
  const del = document.createElement("button");
  del.type = "button";
  del.className = "btn-remove";
  del.textContent = "✕";
  del.title = "ลบไฟล์";
  del.onclick = onRemove;
  li.appendChild(del);
  return li;
}

function renderFiles() {
  $("fileList").innerHTML = "";
  files.forEach((f, i) =>
    $("fileList").appendChild(fileItem(
      `${escapeHtml(f.name)} <small class="file-size">(${formatSize(f.size)})</small>`,
      () => { files.splice(i, 1); $("error").textContent = ""; renderFiles(); }
    )));
}

function renderExistingFiles() {
  $("existingFileList").innerHTML = "";
  existingAttachments.forEach((key, i) =>
    $("existingFileList").appendChild(fileItem(
      `📎 ${escapeHtml(getRealFileName(key))} <small>(ไฟล์เดิม)</small>`,
      () => { existingAttachments.splice(i, 1); renderExistingFiles(); },
      "existing"
    )));
}

let currentPayClaimId = null;

// เปิด Modal พร้อมแสดงข้อมูลบัญชี
function openPaymentModal(claimId) {
  const c = globalClaims.find((x) => x.claimId === claimId);
  if (!c) return;
  
  currentPayClaimId = claimId;
  
  // สมมติว่าใน API ได้ Join ข้อมูลบัญชีแนบมาใน Object ชื่อ bankInfo แล้ว
  const bankHtml = c.bankInfo
    ? `<p><strong>บัญชีปลายทาง:</strong> ${escapeHtml(c.bankInfo.bankCode)} • ${escapeHtml(c.bankInfo.accountMask)}</p>
       <p><strong>ชื่อบัญชี:</strong> ${escapeHtml(c.bankInfo.accountName)}</p>`
    : `<p style="color: red;"><strong>ผู้ขอยังไม่ได้บันทึกบัญชีรับเงิน</strong></p>`;

  $("paymentBankInfo").innerHTML = `
    <p><strong>ชื่อผู้ขอเบิก:</strong> ${escapeHtml(c.claimantName)}</p>
    <p><strong>ยอดเงินที่ต้องโอน:</strong> <span class="rate">${baht(c.amount)}</span></p>
    <hr style="margin: 10px 0;">
    ${bankHtml}
  `;

  // เคลียร์ค่าเก่าในฟอร์ม
  $("slipFile").value = "";
  $("paymentMsg").textContent = "";
  $("paymentMsg").className = "msg";
  $("btnConfirmPayment").disabled = false;

  document.getElementById('paymentDlg').showModal();
}

// เมื่อกดยืนยันการโอนเงิน
$("btnConfirmPayment").addEventListener("click", async () => {
  const fileInput = $("slipFile");
  if (!fileInput.files || fileInput.files.length === 0) {
    $("paymentMsg").textContent = "กรุณาแนบไฟล์สลิปหลักฐานการโอนเงิน";
    $("paymentMsg").className = "msg err";
    return;
  }

  const file = fileInput.files[0];
  const msg = $("paymentMsg");
  
  msg.textContent = "กำลังอัปโหลดสลิปไปยัง S3...";
  msg.className = "msg";
  $("btnConfirmPayment").disabled = true;

  try {
    // 1. เรียกใช้ฟังก์ชันเดิมเพื่ออัปโหลดไฟล์ขึ้น S3 (อาจจะตั้ง status เป็น PAID เพื่อให้แยกโฟลเดอร์ใน S3 ง่ายๆ)
    const slipS3Key = await uploadToS3(file, "PAID");

    msg.textContent = "อัปโหลดสำเร็จ กำลังอัปเดตสถานะการเบิกจ่าย...";

    // 2. เรียก API (Lambda) เพื่อเปลี่ยนสถานะคำขอเป็น PAID พร้อมส่ง Key ของสลิปไปเก็บใน DB
    await api("/claims/pay", {
      method: "POST", // หรือ PUT ตามที่คุณออกแบบ API ไว้
      body: JSON.stringify({
        claimId: currentPayClaimId,
        paymentSlipKey: slipS3Key,
        status: "PAID"
      })
    });

    document.getElementById('paymentDlg').close();
    
    // โหลดข้อมูลตารางใหม่เพื่อดูสถานะล่าสุด
    loadClaims();
    alert("บันทึกการโอนเงินและอัปเดตสถานะสำเร็จ!");

  } catch (e) {
    msg.textContent = "เกิดข้อผิดพลาด: " + e.message;
    msg.className = "msg err";
    $("btnConfirmPayment").disabled = false;
  }
});
// ---------- อีเวนต์ ----------
$("hours").addEventListener("keydown", (e) => { if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault(); });
$("hours").addEventListener("input", preview);
$("typeSelect").addEventListener("change", preview);
$("btnDraft").addEventListener("click", () => submitClaim("DRAFT"));
$("btnSubmit").addEventListener("click", () => submitClaim("SUBMITTED"));
$("btnCancel").addEventListener("click", () => resetForm());
$("fTerm")?.addEventListener("change", loadClaims);
$("fType")?.addEventListener("change", loadClaims);
$("fStatus")?.addEventListener("change", loadClaims);

// ---------- Modal (<dialog> + showModal แบบเดียวกับ histDlg) ----------
// ปิดได้ 3 ทาง: ปุ่ม [data-close], Esc (dialog ทำให้เอง), คลิกพื้นหลัง
// ตอนเปิดย้าย focus เข้า modal ตอนปิดคืน focus ให้ element ที่เปิด / ล็อก scroll ด้วย CSS body:has(dialog[open])
const dialogOpener = new WeakMap();
const onDialogOpen = {}; // id → ฟังก์ชันที่ต้องเรียกก่อนเปิด (เช่น โหลดข้อมูลการตั้งค่าใหม่)

function openDialog(id, opener) {
  const dlg = $(id);
  if (!dlg || dlg.open) return;
  if (onDialogOpen[id]) onDialogOpen[id]();
  dialogOpener.set(dlg, opener || document.activeElement);
  dlg.showModal();
  (dlg.querySelector("[autofocus]") || dlg.querySelector("[data-close]") || dlg).focus();
}

document.querySelectorAll("dialog.sheet-dlg").forEach((dlg) => {
  dlg.addEventListener("click", (e) => {
    // dialog ไม่มี padding (อยู่ที่ .dlg-inner) คลิกโดนตัว dialog เอง = คลิกพื้นหลัง
    if (e.target === dlg || e.target.closest("[data-close]")) dlg.close();
  });
  dlg.addEventListener("close", () => {
    const el = dialogOpener.get(dlg);
    dialogOpener.delete(dlg);
    if (el && el.isConnected && typeof el.focus === "function") el.focus();
  });
});

// ลิงก์/ปุ่มที่มี data-dialog เปิด modal แทนการเลื่อนหน้า (เช่น แท็บ "ขั้นตอน")
document.addEventListener("click", (e) => {
  const trigger = e.target.closest("[data-dialog]");
  if (!trigger) return;
  e.preventDefault();
  openDialog(trigger.dataset.dialog, trigger);
});
if (location.hash === "#process") openDialog("processDlg");

// ---------- บัญชีรับเงินของฉัน (ระบบเก็บเฉพาะเลขแบบปกปิด) ----------
function showMyBank(b) {
  $("bankCurrent").textContent = b && b.registered
    ? `บัญชีที่บันทึกไว้: ${b.bankCode} • ${b.accountMask} (${b.accountName})`
    : "ยังไม่ได้บันทึกบัญชีรับเงิน";
  if (b && b.registered) {
    $("bankCode").value = b.bankCode;
    $("bankName").value = b.accountName;
  }
  document.dispatchEvent(new CustomEvent("bank-updated", { detail: b })); // ให้การ์ดบนแดชบอร์ดอัปเดต (ui.js)
}

async function loadMyBank() {
  if (!hasRole("Teacher", "TA")) return;
  try {
    showMyBank(await api("/me/bank"));
  } catch (e) {
    $("bankCurrent").textContent = "โหลดข้อมูลบัญชีไม่ได้: " + e.message;
  }
}

$("btnSaveBank").addEventListener("click", async () => {
  const msg = $("bankMsg");
  msg.className = "msg";
  msg.textContent = "กำลังบันทึก...";
  try {
    const saved = await api("/me/bank", {
      method: "POST",
      body: JSON.stringify({
        bankCode: $("bankCode").value.trim(),
        accountNumber: $("bankNumber").value.trim(),
        accountName: $("bankName").value.trim(),
      }),
    });
    $("bankNumber").value = ""; // ไม่ทิ้งเลขเต็มไว้บนหน้าจอ
    showMyBank(saved);
    msg.textContent = "บันทึกบัญชีแล้ว (ระบบเก็บเฉพาะเลขที่ปกปิด)";
    msg.classList.add("ok");
  } catch (e) {
    msg.textContent = e.message;
    msg.classList.add("err");
  }
});

document.addEventListener("auth-ready", () => { if (ME) loadMyBank(); });

// ---------- การตั้งค่า: ชื่อที่แสดง (displayName) ----------
const NAME_MIN = 2, NAME_MAX = 60;
let MY_PROFILE = null;

function applyProfile(p) {
  MY_PROFILE = { displayName: (p && p.displayName) || "" };
  $("displayName").value = MY_PROFILE.displayName;
  document.dispatchEvent(new CustomEvent("profile-updated", { detail: MY_PROFILE }));
}

async function loadMyProfile() {
  if (!ME) return;
  try {
    applyProfile(await api("/me/profile"));
  } catch (e) {
    $("profileMsg").className = "msg err";
    $("profileMsg").textContent = "โหลดชื่อที่แสดงไม่ได้: " + e.message;
  }
}

$("btnSaveProfile").addEventListener("click", async () => {
  const msg = $("profileMsg");
  const btn = $("btnSaveProfile");
  const name = $("displayName").value.trim();
  msg.className = "msg";
  const len = [...name].length;
  if (len < NAME_MIN || len > NAME_MAX) { // ตรวจความยาวเบื้องต้น ส่วนอักขระต้องห้าม server ตรวจและตอบ 400
    msg.textContent = `ชื่อที่แสดงต้องยาว ${NAME_MIN}–${NAME_MAX} ตัวอักษร`;
    msg.classList.add("err");
    return;
  }
  msg.textContent = "กำลังบันทึก...";
  btn.disabled = true;
  try {
    const saved = await api("/me/profile", { method: "POST", body: JSON.stringify({ displayName: name }) });
    applyProfile(saved);
    msg.textContent = saved.updatedClaims
      ? `บันทึกชื่อแล้ว และอัปเดตชื่อในคำขอที่ยังแก้ไขได้ ${fmtNum(saved.updatedClaims)} รายการ`
      : "บันทึกชื่อแล้ว";
    msg.classList.add("ok");
    if (typeof loadClaims === "function") loadClaims();
  } catch (e) {
    msg.textContent = e.message;
    msg.classList.add("err");
  } finally {
    btn.disabled = false;
  }
});

// ชื่อที่แสดงบนแถบด้านบน + แถบแจ้งเตือนถ้ายังไม่ได้ตั้งชื่อ (ใช้ textContent ไม่ใส่ HTML)
document.addEventListener("profile-updated", (e) => {
  const name = (e.detail && e.detail.displayName) || "";
  $("profileBanner").hidden = !ME || !!name;
  const label = document.querySelector("#userBox .user-email");
  if (label && ME) {
    label.textContent = name || ME.email || "";
    label.title = name ? `${name} (${ME.email || ""})` : ME.email || "";
  }
});
document.addEventListener("auth-ready", () => { if (ME) loadMyProfile(); });

// เปิดการตั้งค่า (ปุ่มเฟือง / เมนู "บัญชีรับเงิน") แล้วโหลดข้อมูลล่าสุดทุกครั้ง
onDialogOpen.settingsDlg = () => {
  $("profileMsg").textContent = "";
  $("bankMsg").textContent = "";
  loadMyProfile();
  loadMyBank();
};

//filter try
let filterMasters = {
  types: [],
  terms: [],
  roles: []
};
function buildFilterMastersFromData(claims) {
  if (!Array.isArray(claims)) return;

  // 1. ดึงประเภทคำขอที่ไม่ซ้ำกัน
  const typesMap = new Map();
  claims.forEach((c) => {
    if (c.typeId && c.typeName) typesMap.set(String(c.typeId), c.typeName);
  });
  filterMasters.types = Array.from(typesMap.entries()).map(([id, label]) => ({ id, label }));

  // 2. ดึงภาคการศึกษาที่ไม่ซ้ำกัน
  const uniqueTerms = [...new Set(claims.map((c) => c.term).filter(Boolean))];
  filterMasters.terms = uniqueTerms.map((t) => ({ id: t, label: t }));

  // 3. ดึงบทบาทผู้ขอ (role) ที่ได้จาก DynamoDB ไม่ให้ซ้ำกัน
  const uniqueRoles = [...new Set(claims.map((c) => c.role).filter(Boolean))];
  filterMasters.roles = uniqueRoles.map((r) => ({
    id: r,
    label: r === "TA" ? "ผู้ช่วยสอน (TA)" : `อาจารย์ (${r})`,
  }));
}
$("btnAddFilter")?.addEventListener("click", () => {
  const menu = $("filterMenu");
  if (menu) menu.hidden = !menu.hidden;
});

// 2. เมื่อคลิกเลือกประเภทตัวกรองในเมนู
$("filterMenu")?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-type]");
  if (btn) {
    addFilterItem(btn.dataset.type);
    $("filterMenu").hidden = true; // ปิดเมนูหลังเลือกเสร็จ
  }
});
function onFilterChange() {
  if (typeof applyDynamicFilters === "function") applyDynamicFilters();
  if (typeof applyReviewFilters === "function") applyReviewFilters();
}
// 3. ฟังก์ชันสร้างชิปตัวกรองเพิ่มลงในหน้าจอ
function addFilterItem(filterType) {
  const filterId = "filter_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6);
  const container = $("activeFilters");
  if (!container) return;

  const itemEl = document.createElement("div");
  itemEl.className = "filter-chip";
  itemEl.dataset.id = filterId;
  itemEl.dataset.type = filterType;

  let inputHtml = "";

  // ดึงตัวเลือกจาก filterMasters ที่สกัดไว้
  if (filterType === "type") {
    const opts = filterMasters.types.map(t => `<option value="${t.id}">${escapeHtml(t.label)}</option>`).join("");
    inputHtml = `<label>ประเภท: <select class="f-val"><option value="">ทั้งหมด</option>${opts}</select></label>`;
  } 
  else if (filterType === "term") {
    const opts = filterMasters.terms.map(t => `<option value="${t.id}">${escapeHtml(t.label)}</option>`).join("");
    inputHtml = `<label>ภาค: <select class="f-val"><option value="">ทั้งหมด</option>${opts}</select></label>`;
  } 
  else if (filterType === "role") {
    const opts = filterMasters.roles.map(r => `<option value="${r.id}">${escapeHtml(r.label)}</option>`).join("");
    inputHtml = `<label>ผู้ขอ: <select class="f-val"><option value="">ทั้งหมด</option>${opts}</select></label>`;
  } 
  else if (filterType === "dateRange") {
    inputHtml = `<label>ช่วงวันที่: <input type="date" class="f-date-from"> ถึง <input type="date" class="f-date-to"></label>`;
  }

  itemEl.innerHTML = `
    ${inputHtml}
    <button type="button" class="btn-remove-filter" onclick="removeFilterItem('${filterId}')">✕</button>
  `;

  container.appendChild(itemEl);

  // เมื่อเปลี่ยนค่าใน dropdown หรือวันที่ ให้สั่งกรองข้อมูลทันที
  itemEl.querySelectorAll("select, input").forEach((el) => {
    el.addEventListener("change", () => {
      if (typeof applyReviewFilters === "function") applyReviewFilters();
    });
  });

  if (typeof applyReviewFilters === "function") applyReviewFilters();
}

// 4. ฟังก์ชันลบชิปตัวกรองออก
window.removeFilterItem = function (filterId) {
  const el = document.querySelector(`[data-id="${filterId}"]`);
  if (el) {
    el.remove();
    if (typeof applyReviewFilters === "function") applyReviewFilters();
  }
};
function applyDynamicFilters() {
  const container = $("activeFilters");
  if (!container) return;

  const filterElements = container.querySelectorAll(".filter-chip");
  const activeFilters = [];

  // อ่านค่าจากทุก ชิปตัวกรอง ที่ถูกสร้างบน UI
  filterElements.forEach((el) => {
    const type = el.dataset.type;
    if (type === "dateRange") {
      const from = el.querySelector(".f-date-from")?.value;
      const to = el.querySelector(".f-date-to")?.value;
      if (from || to) activeFilters.push({ type, from, to });
    } else {
      const val = el.querySelector(".f-val")?.value;
      if (val) activeFilters.push({ type, value: val });
    }
  });

  // นำข้อมูลคำขอทั้งหมดมาเตรียมกรอง
  let filtered = [...globalClaims];

  // 1) กรองตาม ประเภท, ภาคการศึกษา, บทบาท (เงื่อนไข AND - ต้องตรงตามที่เลือก)
  activeFilters.forEach((f) => {
    if (f.type === "type") {
      filtered = filtered.filter((c) => String(c.typeId) === String(f.value));
    } else if (f.type === "term") {
      filtered = filtered.filter((c) => c.term === f.value);
    } else if (f.type === "role") {
      filtered = filtered.filter((c) => c.role === f.value);
    }
  });

  // 2) กรองตามช่วงวันที่ (เงื่อนไข OR - หากเพิ่มช่วงวันที่หลายอัน ซ้ำกัน ถ้าตรงช่วงใดช่วงหนึ่งจะแสดงผลทันที)
  const dateFilters = activeFilters.filter((f) => f.type === "dateRange");
  if (dateFilters.length > 0) {
    filtered = filtered.filter((c) => {
      const claimDate = c.date;
      if (!claimDate) return true;

      return dateFilters.some((df) => {
        const afterFrom = !df.from || claimDate >= df.from;
        const beforeTo = !df.to || claimDate <= df.to;
        return afterFrom && beforeTo;
      });
    });
  }

  // วาดผลลัพธ์ลงตารางรายการคำขอ (#claimRows)
  const tbody = $("claimRows");
  if (tbody) {
    tbody.innerHTML = filtered.length
      ? filtered.map(claimRow).join("")
      : '<tr><td colspan="10" style="text-align:center;">ไม่พบข้อมูลที่ตรงกับตัวกรอง</td></tr>';
  }
}

// loadClaims() / loadReview() ถูกเรียกใน review.js ตอน auth-ready
loadTypes();