# Lịch công tác Lãnh đạo Ban Tuyên giáo Tỉnh uỷ Cao Bằng

Ứng dụng web gồm 2 trang:

- `index.html`: trang xem lịch, công khai, không cần đăng nhập; tự cập nhật ngay khi lịch thay đổi (không cần tải lại trang); hiển thị tốt trên máy tính và điện thoại.
- `admin.html`: trang nhập lịch, phải đăng nhập.

Dữ liệu lưu trên Firebase (Firestore), giao diện đăng trên GitHub Pages. Gói miễn phí (Spark) của Firebase đủ cho quy mô sử dụng nội bộ.

## Chức năng

Trang xem lịch:
- Xem theo tuần: Tuần trước, Tuần sau, Tuần này; chọn năm và chọn tuần từ danh sách (tuần đã có lịch đánh dấu ●).
- Lọc xem lịch của từng Lãnh đạo Ban hoặc nhóm CBCC khác thuộc Ban; nút "Tất cả" để xem toàn bộ.
- Hai dạng hiển thị: Dạng bảng, Dạng thẻ (điện thoại mặc định Dạng thẻ, tự cuộn tới ngày hôm nay).
- Xuất file theo đúng bộ lọc đang xem: Tải PDF, Tải Word (.docx), In. Chọn khổ A4 dọc (mặc định theo Hướng dẫn số 05-HD/VPTW) hoặc A4 ngang; chọn trình bày theo thể thức văn bản Thông báo hoặc chỉ in bảng lịch.
- Ô lịch vừa được cập nhật được tô sáng; dòng trạng thái báo thời điểm đồng bộ, báo khi mất kết nối.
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

Quyền được kiểm soát ở cả giao diện và máy chủ (`firestore.rules`).

## Chế độ chạy thử

Khi `js/config.js` chưa điền thông tin Firebase, ứng dụng tự chạy ở chế độ chạy thử: dữ liệu lưu trong trình duyệt, đồng bộ tức thời giữa các tab của cùng trình duyệt. Tài khoản chạy thử (mật khẩu `demo123`): `quantri@demo.vn`, `vanphong@demo.vn`, `lanhdao1@demo.vn`.

Lưu ý: không mở trực tiếp file `index.html` bằng cách nhấp đúp (trình duyệt chặn mô-đun JavaScript khi mở từ ổ đĩa). Đăng lên GitHub Pages (Phần B) rồi mở theo địa chỉ web.

## Phần A. Thiết lập Firebase (làm 1 lần)

1. Vào https://console.firebase.google.com, tạo project mới (VD `lich-cong-tac-btgtu`), tắt Google Analytics.
2. Build > Firestore Database > Create database, chọn khu vực `asia-southeast1`, Production mode.
3. Tab Rules: xoá nội dung mẫu, dán toàn bộ file `firestore.rules`, bấm Publish.
4. Build > Authentication > Get started > Sign-in method > bật Email/Password.
5. Tab Users > Add user: tạo tài khoản quản trị đầu tiên. Ghi lại UID của tài khoản.
6. Trong Firestore, tạo collection `accounts`, document có ID đúng bằng UID ở bước 5, gồm các trường:
   - `email` (string), `displayName` (string, họ tên), `position` (string, chức vụ)
   - `role` (string) = `admin`
   - `leaderId` (string) = để trống
   - `disabled` (boolean) = `false`
7. Project settings > Your apps > biểu tượng `</>` > đăng ký Web app; sao chép các giá trị `firebaseConfig` vào `js/config.js` (thay các chữ `DIEN_...`).
8. Authentication > Settings > Authorized domains: thêm tên miền GitHub Pages (VD `ten-tai-khoan.github.io`).

Các giá trị trong `firebaseConfig` không phải thông tin bí mật; quyền truy cập do `firestore.rules` và Authentication kiểm soát.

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
| `js/config.js` | Cấu hình Firebase, danh mục khởi tạo |
| `js/store.js` | Kết nối dữ liệu (Firebase hoặc chạy thử) |
| `js/common.js` | Hàm ngày, tuần, định dạng |
| `js/export.js` | Xuất Word, PDF, in |
| `js/import-docx.js` | Đọc lịch từ file Word |
| `firestore.rules` | Quy tắc phân quyền, dán vào Firebase Console |

## Ghi chú kỹ thuật

- Tệp Word xuất ra: Times New Roman; A4; lề trên 20 mm, dưới 20 mm, trái 30 mm, phải 15 mm; số trang giữa, cỡ 14, cách mép trên 10 mm, không hiện ở trang đầu; dòng tiêu đề bảng lặp lại ở các trang sau. Số văn bản, ngày tháng để trống để ghi khi ban hành.
- Tệp PDF tải trực tiếp được dựng dạng ảnh trang (không chọn được chữ). Cần PDF có chữ chọn được: bấm In rồi chọn "Lưu dưới dạng PDF".
- Bảng 5 cột trên A4 dọc khá hẹp; khi cần dễ đọc, chọn A4 ngang.
- Nhận diện giấy mời dựa trên cách viết thông dụng của văn bản hành chính, kết quả luôn hiển thị để kiểm tra trước khi lưu. File Word cũ (.doc) cần lưu lại thành .docx hoặc PDF.
- Thư viện dùng qua CDN: Firebase JS SDK 10.13.0 (gstatic.com), JSZip 3.10.1, html2pdf.js 0.10.1, pdf.js 4.10.38, Tesseract.js 5.1.1 (jsdelivr.net). Mạng cơ quan cần truy cập được các địa chỉ này.
