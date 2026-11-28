// ค่าเชื่อมต่อของหน้าเว็บ (ชี้ไปที่ระบบหลัก)
// ถ้าจะให้เว็บชี้ไป stack ที่สร้างจาก IaC ให้คัดลอก infra/out/config-<stack>.js มาทับไฟล์นี้
window.APP_CONFIG = {
  apiBase: "https://6n0mb8bvze.execute-api.us-east-1.amazonaws.com",
  cognitoDomain: "https://cs361-claim-g13.auth.us-east-1.amazoncognito.com",
  clientId: "5qljmkmpa1o4kb0sl1c1u129fa",
};
