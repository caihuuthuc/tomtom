// Kiểu cho file nhập dưới dạng chữ (xem [[rules]] trong wrangler.toml)
declare module "*.css" {
  const text: string;
  export default text;
}
