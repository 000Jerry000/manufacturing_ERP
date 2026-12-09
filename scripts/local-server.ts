/** 開発用 PostgreSQL(scripts/local-db.ts で起動する)の接続先。開発専用の値で、127.0.0.1 だけで待ち受ける。.env.example と合わせること */
export const LOCAL_SERVER = { host: "127.0.0.1", port: 5433, user: "erp", password: "erp_local_dev" };

const { host, port, user, password } = LOCAL_SERVER;
export const LOCAL_SERVER_URL = `postgresql://${user}:${password}@${host}:${port}`;

/** 発表用のデモ環境のデータベース。README に載せたパスワードでログインできるため、外に出さない */
export const DEMO_DATABASE = "erp_demo";
