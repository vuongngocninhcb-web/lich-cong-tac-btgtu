// ============================================================================
// config.js — CẤU HÌNH ỨNG DỤNG
// Nơi lưu dữ liệu (chọn 1 trong 2):
//  - Google Sheet + Apps Script: dán URL ứng dụng web vào GAS_URL (README, Phần A).
//    Trang xem tự làm mới 2 phút một lần, bấm dòng trạng thái để tải ngay.
//  - Firebase: để trống GAS_URL và điền firebaseConfig (cập nhật thời gian thực).
// Khi chưa điền cả hai, ứng dụng chạy ở CHẾ ĐỘ CHẠY THỬ (dữ liệu chỉ lưu trên
// trình duyệt đang dùng).
// Danh mục lãnh đạo, thông tin văn bản xuất ra được nhập/sửa ngay trong trang
// nhập liệu; giá trị DEFAULT_CONFIG dưới đây chỉ dùng khởi tạo lần đầu.
// ============================================================================

export const GAS_URL = "https://script.google.com/macros/s/AKfycbwF0XKYncxxAicS88vt8LM4msD1gX_-1Ov-HWMVpZ16hbYJ1Ljbd9fRNHmbQQvaAtCZNQ/exec";

export const firebaseConfig = {
  apiKey: "DIEN_API_KEY",
  authDomain: "DIEN_PROJECT_ID.firebaseapp.com",
  projectId: "DIEN_PROJECT_ID",
  storageBucket: "DIEN_PROJECT_ID.firebasestorage.app",
  messagingSenderId: "DIEN_SENDER_ID",
  appId: "DIEN_APP_ID",
};

export const USE_GAS = /^https:\/\/script\.google(usercontent)?\.com\//.test(GAS_URL);
export const IS_DEMO = !USE_GAS && String(firebaseConfig.apiKey || "").startsWith("DIEN");

// Danh mục khởi tạo: 04 Lãnh đạo Ban + 01 nhóm CBCC khác thuộc Ban.
// Họ tên để trống, nhập trong mục "Danh mục lãnh đạo" của trang nhập liệu.
export const DEFAULT_CONFIG = {
  persons: [
    { id: "ld1", name: "", title: "Trưởng Ban", kind: "leader" },
    { id: "ld2", name: "", title: "Phó Trưởng Ban", kind: "leader" },
    { id: "ld3", name: "", title: "Phó Trưởng Ban", kind: "leader" },
    { id: "ld4", name: "", title: "Phó Trưởng Ban", kind: "leader" },
    { id: "cbcc", name: "CBCC khác thuộc Ban", title: "", kind: "group" },
  ],
  org: {
    capTren: "TỈNH UỶ CAO BẰNG",
    coQuan: "BAN TUYÊN GIÁO",
    kyHieu: "BTGTU",
    loaiKyHieu: "TB",
    diaDanh: "Cao Bằng",
    tenDonVi: "Ban Tuyên giáo Tỉnh uỷ Cao Bằng",
  },
  doc: {
    loaiVanBan: "THÔNG BÁO",
    trichYeu: "Lịch công tác của Lãnh đạo Ban Tuyên giáo Tỉnh uỷ",
    quyenHan: "T/L TRƯỞNG BAN",
    chucVu: "CHÁNH VĂN PHÒNG",
    hoTen: "",
    noiNhan: "- Lãnh đạo Ban;\n- Các phòng thuộc Ban;\n- Lưu Văn phòng Ban.",
    orientation: "portrait",
  },
};
