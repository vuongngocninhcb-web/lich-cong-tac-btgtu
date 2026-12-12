# Lịch công tác Lãnh đạo Ban Tuyên giáo Tỉnh uỷ Cao Bằng

Ứng dụng web gồm 2 trang:

- `index.html`: trang xem lịch, công khai, không cần đăng nhập; hiển thị tốt trên máy tính và điện thoại.
- `admin.html`: trang nhập lịch, phải đăng nhập.

Dữ liệu lưu trong một Google Sheet của Ban, qua Google Apps Script; giao diện đăng trên GitHub Pages. Trang xem tự làm mới 2 phút một lần (bấm dòng trạng thái ở đầu trang để tải ngay). Có thể chuyển sang Firebase nếu cần cập nhật tức thời (Phụ lục).

## Chức năng

Trang xem lịch:
- Xem theo tuần: Tuần trước, Tuần sau, Tuần này; chọn năm và chọn tuần từ danh sách (tuần đã có lịch đánh dấu ●).
- Lọc xem lịch của từng Lãnh đạo Ban hoặc nhóm CBCC khác thuộc Ban; nút "Tất cả" để xem toàn bộ.
- Hai dạng hiển thị: Dạng bảng, Dạng thẻ (điện thoại mặc định Dạng thẻ, tự cuộn tới ngày hôm nay).
- Xuất file theo đúng bộ lọc đang xem: Tải PDF, Tải Word (.docx), In. Chọn khổ A4 dọc (mặc định theo Hướng dẫn số 05-HD/VPTW) hoặc A4 ngang; chọn trình bày theo thể thức văn bản Thông báo hoặc chỉ in bảng lịch.
- Ô lịch vừa được cập nhật được tô sáng; dòng trạng thái báo thời điểm cập nhật, báo khi mất kết nối.
- Đường dẫn chia sẻ giữ nguyên tuần và người đang lọc, ví dụ `index.html#w=2026-W51&p=ld2`.

Trang nhập lịch:
- Nhập nội dung buổi Sáng, Chiều cho từng người, từng ngày. Lịch buổi tối ghi trong ô Chiều, bắt đầu bằng "Tối:" (tự xuống dòng, in đậm nhãn khi hiển thị).
- Thêm lịch từ giấy mời, công văn mời, kế hoạch, thông báo (PDF, Word .docx, ảnh chụp hoặc PDF scan): tự nhận diện ngày, giờ, địa điểm, nội dung, chủ trì; người nhập kiểm tra, chọn Lãnh đạo Ban tham dự rồi Lưu. Ảnh và PDF scan được nhận dạng chữ (OCR) ngay trên trình duyệt.
- Nạp lịch tuần từ "Chương trình công tác cơ quan" xuất từ hệ thống điều hành (PDF, Word): xếp sự kiện vào cột lãnh đạo theo họ tên; buổi không có lịch ghi "Làm việc tại cơ quan" (Thứ Hai đến Thứ Sáu) hoặc "Nghỉ" (Thứ Bảy, Chủ Nhật).
- Sao chép từ tuần trước; Xoá trắng tuần; Thông báo chung của tuần.
- Ô đang sửa chưa lưu được tô vàng; nếu người khác vừa lưu cùng ô, ô chuyển viền đỏ để cân nhắc trước khi lưu.
- Danh mục lãnh đạo (họ tên, chức vụ, thứ tự cột); Thông tin văn bản xuất (tên cơ quan, ký hiệu, trích yếu, quyền hạn ký, người ký, nơi nhận); Tài khoản; Lượt xem.

Phân quyền:

| Vai trò | Nhập lịch | Danh mục, thông tin văn bản, thông báo chung | Tài khoản |
|---|---|---|---|
| Quản trị | Tất cả các cột | Có | Có |
| Lãnh đạo Văn phòng | Tất cả các cột | Có | Không |
| Lãnh đạo Ban | Chỉ cột của mình (tài khoản gắn với một lãnh đạo trong danh mục) | Không | Không |

Quyền được kiểm soát ở cả giao diện và máy chủ (Apps Script kiểm tra từng yêu cầu ghi).

## Chế độ chạy thử

Khi `js/config.js` chưa điền URL Apps Script (GAS_URL), ứng dụng tự chạy ở chế độ chạy thử: dữ liệu lưu trong trình duyệt, đồng bộ tức thời giữa các tab của cùng trình duyệt. Tài khoản chạy thử (mật khẩu `demo123`): `quantri@demo.vn`, `vanphong@demo.vn`, `lanhdao1@demo.vn`.

Lưu ý: không mở trực tiếp file `index.html` bằng cách nhấp đúp (trình duyệt chặn mô-đun JavaScript khi mở từ ổ đĩa). Đăng lên GitHub Pages (Phần B) rồi mở theo địa chỉ web.

## Phần A. Tạo máy chủ dữ liệu Google Sheet + Apps Script (làm 1 lần)

1. Tạo Google Sheet mới (VD "Lịch công tác BTGTU - Dữ liệu") bằng tài khoản Google của cơ quan hoặc người quản trị. Không cần chia sẻ Sheet cho ai.
2. Trong Sheet: Tiện ích mở rộng > Apps Script. Xoá nội dung mẫu, dán toàn bộ file `apps-script/Code.gs`, bấm Lưu.
3. Sửa 2 dòng đầu file: `EMAIL_QUAN_TRI` (tên đăng nhập Quản trị) và `MAT_KHAU_QUAN_TRI` (mật khẩu ban đầu). Bấm Lưu.
4. Chọn hàm `caiDat` trên thanh công cụ, bấm Chạy, cấp quyền theo hướng dẫn của Google (chọn tài khoản > Nâng cao > Đi tới ... > Cho phép). Sheet sẽ có các trang tính Lich, Tuan, CauHinh, TaiKhoan, ThongKe.
5. Triển khai > Tuỳ chọn triển khai mới > biểu tượng bánh răng > Ứng dụng web:
   - Thực thi với tư cách: Tôi
   - Người có quyền truy cập: Bất kỳ ai
   
   Bấm Triển khai, sao chép URL ứng dụng web (dạng `https://script.google.com/macros/s/.../exec`).
6. Mở `js/config.js`, dán URL vào `GAS_URL`, lưu và đưa lên GitHub.
7. Mở trang nhập lịch, đăng nhập bằng tài khoản ở bước 3, đổi mật khẩu ngay (nút Đổi mật khẩu).

Khi sửa `Code.gs` về sau: Triển khai > Quản lý triển khai > Chỉnh sửa > Phiên bản: Phiên bản mới > Triển khai (giữ nguyên URL).

Lưu ý:
- Không sửa tên trang tính, dòng tiêu đề trong Sheet. Có thể xem, sao lưu dữ liệu trực tiếp trong Sheet; nên sửa lịch qua trang nhập lịch.
- Mật khẩu lưu dạng mã băm, phiên đăng nhập giữ 30 ngày. Quên mật khẩu: Quản trị bấm "Đặt mật khẩu" ở mục Tài khoản.
- Sheet chỉ chủ sở hữu mở được; trang web đọc, ghi qua Apps Script.

## Phần B. Đăng lên GitHub Pages

1. Tạo repository mới (VD `lich-cong-tac-btgtu`), để Public.
2. Tải toàn bộ tệp, thư mục trong bộ mã nguồn lên (giữ nguyên thư mục `js`).
3. Settings > Pages > Source: Deploy from a branch, Branch `main`, thư mục `/ (root)` > Save.
4. Sau 1-2 phút: trang xem lịch tại `https://<tai-khoan>.github.io/lich-cong-tac-btgtu/`, trang nhập lịch tại `.../admin.html`.

## Phần C. Sau khi đăng nhập lần đầu (tài khoản Quản trị)

1. Mở "Danh mục lãnh đạo": nhập họ tên, chức vụ của 04 Lãnh đạo Ban và nhóm CBCC khác thuộc Ban, sắp xếp thứ tự cột, bấm Lưu.
2. Mở "Thông tin văn bản xuất": kiểm tra tên cơ quan, ký hiệu, trích yếu, quyền hạn ký, họ tên người ký, nơi nhận.
3. Mở "Tài khoản": tạo tài khoản cho Lãnh đạo Ban (chọn vai trò Lãnh đạo Ban và gắn đúng người trong danh mục) và Lãnh đạo Văn phòng.

## Cấu trúc tệp

| Tệp | Vai trò |
|---|---|
| `index.html`, `js/view.js` | Trang xem lịch |
| `admin.html`, `admin.css`, `js/admin.js` | Trang nhập lịch, quản lý |
| `app.css` | Giao diện chung |
| `js/config.js` | URL Apps Script (hoặc cấu hình Firebase), danh mục khởi tạo |
| `js/store.js` | Kết nối dữ liệu (Apps Script, Firebase hoặc chạy thử) |
| `js/common.js` | Hàm ngày, tuần, định dạng |
| `js/export.js` | Xuất Word, PDF, in |
| `js/import-docx.js` | Đọc lịch từ file Word |
| `apps-script/Code.gs` | Máy chủ dữ liệu, dán vào Apps Script của Google Sheet |
| `firestore.rules` | Quy tắc phân quyền khi dùng Firebase |

## Ghi chú kỹ thuật

- Tệp Word xuất ra: Times New Roman; A4; lề trên 20 mm, dưới 20 mm, trái 30 mm, phải 15 mm; số trang giữa, cỡ 14, cách mép trên 10 mm, không hiện ở trang đầu; dòng tiêu đề bảng lặp lại ở các trang sau. Số văn bản, ngày tháng để trống để ghi khi ban hành.
- Tệp PDF tải trực tiếp được dựng dạng ảnh trang (không chọn được chữ). Cần PDF có chữ chọn được: bấm In rồi chọn "Lưu dưới dạng PDF".
- Bảng 5 cột trên A4 dọc khá hẹp; khi cần dễ đọc, chọn A4 ngang.
- Nhận diện giấy mời dựa trên cách viết thông dụng của văn bản hành chính, kết quả luôn hiển thị để kiểm tra trước khi lưu. File Word cũ (.doc) cần lưu lại thành .docx hoặc PDF.
- Thư viện dùng qua CDN: JSZip 3.10.1, html2pdf.js 0.10.1, pdf.js 4.10.38, Tesseract.js 5.1.1 (jsdelivr.net). Mạng cơ quan cần truy cập được các địa chỉ này.

## Phụ lục. Dùng Firebase thay cho Google Sheet

Để cập nhật tức thời không cần tải lại: tạo project Firebase (Firestore, Authentication Email/Password), dán `firestore.rules` vào Firestore > Rules, tạo tài khoản quản trị và tài liệu `accounts/{UID}` có `role` = `admin`, điền `firebaseConfig` và để trống `GAS_URL` trong `js/config.js`.
