// ============================================================================
// config.js — CẤU HÌNH ỨNG DỤNG
// 1) Điền thông tin project Firebase vào firebaseConfig (xem README.md, Phần A).
//    Khi chưa điền (còn chữ "DIEN_..."), ứng dụng tự chạy ở CHẾ ĐỘ CHẠY THỬ:
//    dữ liệu lưu tạm trong trình duyệt, dùng để xem trước giao diện, chức năng.
// 2) Danh mục lãnh đạo, thông tin văn bản xuất ra được nhập/sửa ngay trong
//    trang nhập liệu; giá trị dưới đây chỉ dùng khởi tạo lần đầu.
// ============================================================================

export const firebaseConfig = {
  apiKey: "DIEN_API_KEY",
  authDomain: "DIEN_PROJECT_ID.firebaseapp.com",
  projectId: "DIEN_PROJECT_ID",
  storageBucket: "DIEN_PROJECT_ID.firebasestorage.app",
  messagingSenderId: "DIEN_SENDER_ID",
  appId: "DIEN_APP_ID",
};

export const IS_DEMO = String(firebaseConfig.apiKey || "").startsWith("DIEN");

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
