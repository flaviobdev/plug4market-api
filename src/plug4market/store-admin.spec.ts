import { of, throwError } from 'rxjs';
import { StoreAdmin } from './store-admin';
import { AuthService } from '../auth/auth.service';
import { Role } from '../common/enums/role.enum';

const cnpj = '12345678000100';
const sh = '22222222000100';
const original = { ...process.env };
beforeAll(() => {
  process.env.PLUG4MARKET_LOGIN = 'teste';
  process.env.PLUG4MARKET_PASSWORD = 'teste';
  process.env.PLUG4MARKET_CNPJ_SOFTWARE_HOUSE = sh;
});
afterAll(() => { process.env = original; });

function fixture() {
  const profile = { id: 12, nome: 'Empresa', nomefantasia: 'Loja', ie: 'ISENTO',
    cep: '60000-000', rua: 'Rua A', numero: '42', bairro: 'Centro', cidade: 'Fortaleza', estado: 'ce' };
  const stores: any[] = [];
  const db = {
    perfil: { findUnique: async () => profile },
    usuario: { findMany: async () => [{ id: 7, nome: 'Operador' }] },
    plugmarket_loja_config: {
      findMany: async () => stores,
      create: jest.fn(async ({ data }) => stores.push({ ...data, id: 1 })),
      update: jest.fn(async ({ data }) => Object.assign(stores[0], data)),
    },
  };
  const tenants = {
    storeOwner: async () => ({ cnpj, email: 'a@example.org', responsavel: 'Maria', telefone: '(85) 3333-1111' }),
    getTenantClient: async () => db,
  };
  const http = {
    post: jest.fn((url, ...args: any[]) => of({ data: url === '/auth/login'
      ? { accessToken: 'admin' } : { cnpj, storeIdMarketPlace: 'loja', tokenHub: 'restrito' } })),
    get: jest.fn((url, ...args: any[]) => of({ data: url === '/products'
      ? [] : { accessToken: 'acesso', refreshToken: 'renovacao' } })),
  };
  const sync = jest.fn();
  const redis = { set: jest.fn().mockResolvedValue('OK'), eval: jest.fn() };
  const service = new StoreAdmin(tenants as any, { generateToken: async () => 'interno' } as any,
    http as any, { manual: sync } as any, { client: redis } as any);
  const run = (action: string, user = 7) => service.run('loja', cnpj, action, user);
  return { run, service, stores, profile, http, sync, redis };
}

test('criação usa perfil, operador local e campos do contrato, sem devolver credenciais', async () => {
  const { run, stores, http } = fixture();
  expect(await run('status')).toMatchObject({ linked: false, ready: false, missing: [] });
  const result = await run('create');
  const body = http.post.mock.calls[1][1];
  expect(body).toMatchObject({ companyName: 'Empresa', tradingName: 'Loja', stateRegistration: 'ISENTO',
    responsible: { phone: '8533331111' }, address: { cep: '60000000', state: 'CE' } });
  expect(body).not.toHaveProperty('usuarioId');
  expect(stores[0]).toMatchObject({ usuario_id: 7, empresaId: 12, plugId: 'loja', active: 1 });
  expect(JSON.stringify([result, await run('status')])).not.toMatch(/restrito|renovacao|interno|acesso/);
  await expect(run('create')).rejects.toMatchObject({ status: 409 });
  expect(http.post).toHaveBeenCalledTimes(2);
});

test('vínculo por CNPJ não cria outra loja e permite testar, renovar e sincronizar', async () => {
  const { run, stores, http, sync } = fixture();
  await run('link');
  expect(http.get.mock.calls[0]).toEqual([`/stores/${cnpj}/software-houses/${sh}/token`,
    { headers: { Authorization: 'Bearer admin' }, params: { notEncoded: true } }]);
  await run('test');
  await run('renew');
  await run('sync');
  expect(sync).toHaveBeenCalledWith('loja');
  expect(http.post.mock.calls.some(([url]) => url === '/stores')).toBe(false);
  expect(stores).toHaveLength(1);
});

test('bloqueia CNPJ divergente, operador ausente, perfil incompleto e outra loja ativa antes do HUB', async () => {
  const { service, run, profile, stores, http } = fixture();
  await expect(service.run('loja', sh, 'link', 7)).rejects.toMatchObject({ status: 400 });
  await expect(run('create', 12)).rejects.toMatchObject({ status: 400 });
  profile.nomefantasia = '';
  await expect(run('create')).rejects.toThrow('nome fantasia');
  stores.push({ id: 2, active: 1, cnpj: sh });
  await expect(run('link')).rejects.toMatchObject({ status: 409 });
  expect(http.post).not.toHaveBeenCalled();
});

test('criação parcial orienta recuperar pelo vínculo e não ativa sem teste de catálogo', async () => {
  const { run, http, stores } = fixture();
  http.get.mockImplementationOnce(() => throwError(() => new Error('indisponível')));
  await expect(run('create')).rejects.toThrow('Vincular loja existente');
  expect(stores).toHaveLength(0);
  await run('link');
  http.get.mockImplementationOnce(() => throwError(() => new Error('indisponível')));
  await expect(run('sync')).rejects.toMatchObject({ status: 502 });
});

test('operação simultânea não cria outra loja', async () => {
  const { run, redis, http } = fixture();
  redis.set.mockResolvedValueOnce(null);
  await expect(run('create')).rejects.toMatchObject({ status: 409 });
  expect(http.post).not.toHaveBeenCalled();
});

test('login aguarda a validação da senha antes de emitir o token', async () => {
  const jwt = { signAsync: jest.fn() };
  const users = { findUserByEmail: async () => ({ id: 1, role: Role.SUPER_ADMIN }) };
  const auth = new AuthService({} as any, jwt as any, users as any, { compare: async () => false } as any);
  await expect(auth.loginAdmin({ email: 'a@example.org', password: 'incorreta' })).rejects.toThrow('Senha incorreta');
  expect(jwt.signAsync).not.toHaveBeenCalled();
});

test('configuração independente, pausa persistente e reativação da loja', async () => {
  const { run, service, stores, http } = fixture();
  await run('link');
  expect(await run('status')).toMatchObject({ active: true, syncStock: false, syncPrice: false });
  await expect(run('settings')).rejects.toMatchObject({ status: 400 });
  const saved = stores[0].updatedAt;
  const preferences = { active: false, syncStock: true, syncPrice: false };
  await service.run('loja', cnpj, 'settings', undefined, preferences);
  expect(await run('status')).toMatchObject({ ...preferences, ready: false });
  expect(stores[0].updatedAt).toBe(saved);
  await expect(run('sync')).rejects.toMatchObject({ status: 409 });
  await run('renew');
  expect(await run('status')).toMatchObject(preferences);
  preferences.active = true;
  http.get.mockImplementationOnce(() => throwError(() => new Error('falha')));
  await expect(service.run('loja', cnpj, 'settings', undefined, preferences)).rejects.toMatchObject({ status: 502 });
  expect(stores[0].active).toBe(0);
  await service.run('loja', cnpj, 'settings', undefined, preferences);
  expect(await run('status')).toMatchObject({ ...preferences, ready: true });
});
