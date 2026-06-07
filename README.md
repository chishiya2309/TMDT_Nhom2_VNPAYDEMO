# Demo thanh toán VNPAY Sandbox

Project thực hành tích hợp VNPAY bằng Node.js thuần, không dùng package ngoài. App tạo URL thanh toán sandbox, nhận `ReturnUrl`, nhận `IPN URL`, verify `vnp_SecureHash` bằng HMAC-SHA512 và hiển thị dữ liệu VNPAY trả về.

## 1. Chuẩn bị cấu hình

Tạo file `.env` từ `.env.example`:

```env
PORT=3000
PUBLIC_BASE_URL=https://your-ngrok-url.ngrok-free.app
VNPAY_TMN_CODE=YOUR_SANDBOX_TMN_CODE
VNPAY_HASH_SECRET=YOUR_SANDBOX_HASH_SECRET
VNPAY_PAYMENT_URL=https://sandbox.vnpayment.vn/paymentv2/vpcpay.html
```

Không commit file `.env` lên GitHub. Nếu chưa có `VNPAY_TMN_CODE` và `VNPAY_HASH_SECRET`, đăng ký sandbox tại trang dev của VNPAY rồi điền lại vào `.env`.

## 2. Chạy local

Từ thư mục `vnpay-demo`:

```bash
node server.js
```

Mở:

```text
http://localhost:3000
```

Nếu thiếu cấu hình, trang chủ sẽ báo tên biến môi trường còn thiếu.

## 3. Cấu hình ngrok

Cài và đăng nhập ngrok nếu máy chưa có:

```bash
ngrok config add-authtoken YOUR_NGROK_TOKEN
ngrok http 3000
```

Copy HTTPS URL của ngrok vào `.env`:

```env
PUBLIC_BASE_URL=https://your-ngrok-url.ngrok-free.app
```

Restart server sau khi sửa `.env`.

Các URL dùng với VNPAY sandbox:

```text
ReturnUrl: https://your-ngrok-url.ngrok-free.app/vnpay-return
IPN URL:   https://your-ngrok-url.ngrok-free.app/vnpay-ipn
```

## 4. Luồng demo

1. Mở `http://localhost:3000`.
2. Nhập số tiền hoặc giữ số tiền mẫu.
3. Bấm `Thanh toán qua VNPAY`.
4. Trình duyệt chuyển sang cổng sandbox VNPAY.
5. Chọn ngân hàng/thẻ test, nhập thông tin thanh toán.
6. Sau khi thanh toán, VNPAY chuyển về `/vnpay-return`.
7. Trang kết quả hiển thị `Thanh toán thành công` hoặc `Giao dịch thất bại` cùng bảng dữ liệu trả về.

Thông tin thẻ test thành công theo trang demo sandbox của VNPAY:

```text
Ngân hàng: NCB
Số thẻ: 9704198526191432198
Tên chủ thẻ: NGUYEN VAN A
Ngày phát hành: 07/15
OTP: 123456
```

## 5. Kiểm thử

Từ thư mục `vnpay-demo`:

```bash
node --check server.js
node --test
```

Các test tập trung vào sort params, tạo chữ ký HMAC-SHA512 và verify chữ ký trả về.

## 6. Gợi ý quay video nộp bài

Quay khoảng 30 giây, thao tác nhanh:

1. Màn hình trang chủ có form thanh toán.
2. Bấm `Thanh toán qua VNPAY`.
3. Quay quá trình redirect sang sandbox VNPAY.
4. Nhập thẻ test và OTP.
5. Quay rõ trang `/vnpay-return`, đặc biệt bảng gồm mã đơn hàng, số tiền, ngân hàng, mã giao dịch VNPAY, thời gian thanh toán và trạng thái chữ ký.

## 7. Link tham khảo

- Tài liệu PAY: <https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html>
- Mô hình ReturnUrl/IPN: <https://sandbox.vnpayment.vn/apis/docs/mo-hinh-ket-noi/>
- Trang demo và thẻ test: <https://sandbox.vnpayment.vn/apis/vnpay-demo/>
