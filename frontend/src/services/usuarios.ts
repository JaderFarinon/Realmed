import api from '@/plugins/axios'
export type UsuarioRole =
  | 'masteradmin'
  | 'admin'
  | 'user'
  | 'doctor'
  | 'nurse'
  | 'pharmacist'
  | 'patient'
export type UsuarioStatus = 'active' | 'inactive' | 'blocked'
export type AuthProvider = 'STENCI' | 'LOCAL'
export type AccountType = 'STAFF' | 'SUPPLIER' | 'API'
export interface Usuario {
  id: number
  personId: number
  nome: string
  email: string | null
  telefone: string | null
  documento: string | null
  login: string
  role: UsuarioRole
  status: UsuarioStatus
  stenciLinked: boolean
  authProvider: AuthProvider
  accountType: AccountType
  supplierId: number | null
  supplierName: string | null
  lastLogin: string | null
  createdAt: string
  updatedAt: string | null
  professionalId: number | null
  professionalName: string | null
  faceEnrolled: boolean
}
export interface UsuarioPayload {
  nome: string
  email: string | null
  telefone?: string
  documento: string | null
  login: string
  role: UsuarioRole
  status: UsuarioStatus
  authProvider: AuthProvider
  accountType: AccountType
  supplierId?: number | null
  senha?: string
  confirmarSenha?: string
  apiEndpoints?: string[]
}
export interface ApiEndpoint { key: string; method: string; path: string; fullPath: string; group: string; label: string }
export interface ApiPermissions { userId: number; revision: number; endpoints: string[]; catalog: ApiEndpoint[] }
export const listarEndpointsApi = async () => (await api.get<{ items: ApiEndpoint[] }>('/usuarios/api-endpoints')).data.items
export const obterPermissoesApi = async (id: number) => (await api.get<ApiPermissions>(`/usuarios/${id}/api-permissions`)).data
export const salvarPermissoesApi = async (id: number, revision: number, endpoints: string[]) =>
  (await api.put<ApiPermissions>(`/usuarios/${id}/api-permissions`, { revision, endpoints })).data
export const listarUsuarios = async () => (await api.get<Usuario[]>('/usuarios')).data
export const criarUsuario = async (payload: UsuarioPayload) =>
  (await api.post<Usuario>('/usuarios', payload)).data
export const atualizarUsuario = async (id: number, payload: UsuarioPayload) =>
  (await api.put<Usuario>(`/usuarios/${id}`, payload)).data
export const removerUsuario = async (id: number) => {
  await api.delete(`/usuarios/${id}`)
}
export interface FisioterapeutaOption {
  id: number
  full_name: string
  council_number: string
  state: string
}
export const listarFisioterapeutas = async () =>
  (await api.get<FisioterapeutaOption[]>('/usuarios/physiotherapist-options')).data
export interface SupplierOption { id: number; name: string; cnpj: string | null }
export const listarFornecedores = async () =>
  (await api.get<SupplierOption[]>('/usuarios/supplier-options')).data
export const associarFisioterapeuta = async (userId: number, professionalId: number | null) =>
  (await api.put<Usuario>(`/usuarios/${userId}/physiotherapist`, { professionalId })).data
export const cadastrarFace = async (userId: number, images: string[]) =>
  (await api.post<{ faceEnrolled: boolean }>(`/usuarios/${userId}/face`, { images })).data
export const removerFace = async (userId: number) => {
  await api.delete(`/usuarios/${userId}/face`)
}
