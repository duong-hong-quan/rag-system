export interface User {
  id: string;
  email: string;
  name: string;
  avatar?: string | null;
  role: string;
  department: string;
  domain: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface AuthConfig {
  google_client_id: string | null;
  allowed_domains: string[];
}
