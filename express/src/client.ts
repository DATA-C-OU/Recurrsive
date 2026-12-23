import axios from 'axios';

const api = axios.create({ baseURL: 'https://accounts.example.com', timeout: 5000 });

export async function fetchAccount(id: string): Promise<unknown> {
  return (await api.get(`/remote/${encodeURIComponent(id)}`)).data;
}
export async function saveAccount(id: string, body: unknown): Promise<unknown> {
  return (await api.post('/remote', { id, body })).data;
}
