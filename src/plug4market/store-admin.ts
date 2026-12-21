import { BadGatewayException, BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { InjectQueue } from '@nestjs/bull';
import { Queue } from 'bull';
import { randomUUID } from 'node:crypto';
import { isEmail } from 'class-validator';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { Role } from '../common/enums/role.enum';
import { TenantService } from '../prisma/tenants.service';
import { CatalogSync } from './tasks/catalog-sync';

type Preferences = { active?: boolean; syncStock?: boolean; syncPrice?: boolean };

const clean = (v?: string | null) => v?.trim() ?? '';
const digits = (v?: string | null) => clean(v).replace(/[.\/()\s-]/g, '');

@Injectable()
export class StoreAdmin {
  constructor(
    private readonly tenants: TenantService,
    private readonly auth: AuthService,
    private readonly http: HttpService,
    private readonly catalog: CatalogSync,
    @InjectQueue('catalog-sync') private readonly queue: Queue,
  ) {}

  async run(tenant: string, cnpj: string, action: string, user?: number, preferences: Preferences = {}) {
    if (!['status', 'create', 'link', 'test', 'renew', 'sync', 'settings'].includes(action)) {
      throw new BadRequestException('Ação inválida.');
    }
    const owner = await this.tenants.storeOwner(tenant);
    if (!/^\d{14}$/.test(cnpj) || digits(owner.cnpj) !== cnpj) {
      throw new BadRequestException('O CNPJ não corresponde ao cliente selecionado.');
    }
    if (action === 'status' || action === 'test' || action === 'sync') {
      return this.execute(tenant, cnpj, owner, action, user, preferences);
    }
    const key = 'plug:store:' + cnpj;
    const lock = randomUUID();
    const redis = this.queue.client;
    if (!await redis.set(key, lock, 'EX', 120, 'NX')) {
      throw new ConflictException('Já há uma operação em andamento para esta loja.');
    }
    try {
      return await this.execute(tenant, cnpj, owner, action, user, preferences);
    } finally {
      await redis.eval("if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end", 1, key, lock);
    }
  }

  private async execute(tenant: string, cnpj: string, owner: Awaited<ReturnType<TenantService['storeOwner']>>,
                        action: string, user?: number, preferences: Preferences = {}) {
    const db = await this.tenants.getTenantClient(tenant);
    const profile = await db.perfil.findUnique({
      where: { cnpj }, select: { id: true, nome: true, nomefantasia: true, ie: true, rua: true,
        numero: true, bairro: true, complemento: true, cep: true, cidade: true, estado: true },
    });
    if (!profile) throw new BadRequestException('Confira o CNPJ no perfil da empresa.');
    const configs = await db.plugmarket_loja_config.findMany();
    const matches = configs.filter(s => digits(s.cnpj) === cnpj);
    const store = matches[0];
    if (matches.length > 1 || configs.some(s => s.active && s.id !== store?.id)) {
      throw new ConflictException('Há outra loja ativa ou vínculos duplicados nesta base. Revise antes de prosseguir.');
    }
    const users = await db.usuario.findMany({
      where: { status_id: 1 }, select: { id: true, nome: true }, orderBy: { nome: 'asc' },
    });
    const payload = {
      cnpj, companyName: clean(profile.nome), tradingName: clean(profile.nomefantasia),
      stateRegistration: clean(profile.ie), active: true,
      address: { cep: digits(profile.cep), street: clean(profile.rua), number: clean(profile.numero),
        complement: clean(profile.complemento), neighborhood: clean(profile.bairro),
        city: clean(profile.cidade), state: clean(profile.estado).toUpperCase() },
      responsible: { name: clean(owner.responsavel), email: clean(owner.email),
        phone: digits(clean(owner.celular) || owner.telefone) },
    };
    const { address, responsible } = payload;
    const fields: [string, unknown][] = [
      ['razão social', payload.companyName], ['nome fantasia', payload.tradingName],
      ['inscrição estadual', payload.stateRegistration], ['logradouro', address.street],
      ['número', address.number], ['bairro', address.neighborhood], ['cidade', address.city],
      ['UF', /^[A-Z]{2}$/.test(address.state)], ['CEP', /^\d{8}$/.test(address.cep)],
      ['responsável', responsible.name], ['e-mail', isEmail(responsible.email)],
      ['telefone', /^\d{10,13}$/.test(responsible.phone)],
    ];
    const missing = fields.filter(([, ok]) => !ok).map(([name]) => name);
    const ready = !!(store?.active && store.accessToken && store.refreshToken && store.token_api &&
      store.empresaId === profile.id && users.some(u => u.id === store.usuario_id));
    if (action === 'status') {
      return { linked: !!store, ready, active: store?.active === 1, syncStock: !!store?.sync_stock,
        syncPrice: !!store?.sync_price, user: store?.usuario_id, users, missing, payload,
        environment: process.env.PLUG4MARKET_ENV ?? 'sandbox' };
    }
    if (action === 'settings') {
      const { active, syncStock, syncPrice } = preferences;
      if (!store || typeof active !== 'boolean' || typeof syncStock !== 'boolean' || typeof syncPrice !== 'boolean') {
        throw new BadRequestException('Vincule a loja e informe as três opções de integração.');
      }
      if (active && !ready) {
        if (!store.accessToken || !store.refreshToken || !store.token_api ||
            store.empresaId !== profile.id || !users.some(u => u.id === store.usuario_id)) {
          throw new ConflictException('Renove o vínculo com um usuário ativo antes de habilitar a integração.');
        }
        await this.check(store.accessToken);
      }
      // updatedAt belongs to the access token rotation, not to catalog preferences.
      await db.plugmarket_loja_config.update({
        where: { id: store.id },
        data: { active: active ? 1 : 0, sync_stock: syncStock, sync_price: syncPrice },
      });
      return { message: active ? 'Preferências de integração salvas.' : 'Integração pausada. Preferências preservadas.' };
    }
    if (action === 'test' || action === 'sync') {
      if (!ready || !store?.accessToken) throw new ConflictException('Atualize o vínculo da loja.');
      await this.check(store.accessToken);
      if (action === 'test') return { message: 'Conexão com o catálogo confirmada.' };
      await this.catalog.manual(tenant);
      return { message: 'Sincronização de preço e saldo dos produtos já enviados solicitada.' };
    }
    if (!user || !users.some(u => u.id === user)) throw new BadRequestException('Selecione um usuário ativo da empresa.');
    if (store && action !== 'renew') throw new ConflictException('Vínculo existente. Atualize a situação da loja.');
    if (!store && action === 'renew') throw new ConflictException('Vincule a loja primeiro.');
    if (action === 'create' && missing.length) throw new BadRequestException('Confira ' + missing.join(', ') + '.');
    const sh = digits(process.env.PLUG4MARKET_CNPJ_SOFTWARE_HOUSE);
    const login = process.env.PLUG4MARKET_LOGIN;
    const password = process.env.PLUG4MARKET_PASSWORD;
    if (!/^\d{14}$/.test(sh) || !login || !password) throw new BadRequestException('Configure a conta da software house na API.');
    const token_api = await this.auth.generateToken({ id: user, role: Role.USER });
    let admin: string;
    try {
      const { data } = await firstValueFrom(this.http.post('/auth/login', { login, password }));
      if (!data?.accessToken) throw new Error();
      admin = data.accessToken;
    } catch {
      throw new BadGatewayException('Não foi possível autenticar a conta da software house.');
    }
    const headers = { Authorization: 'Bearer ' + admin };
    let plugId = store?.plugId;
    let tokenHub = store?.tokenHub;
    if (action === 'create') {
      try {
        const { data } = await firstValueFrom(this.http.post('/stores', payload, { headers }));
        if (digits(data?.cnpj) !== cnpj || !data?.storeIdMarketPlace ||
            (data.softwareHouseCnpj && digits(data.softwareHouseCnpj) !== sh)) throw new Error();
        plugId = data.storeIdMarketPlace;
        tokenHub = data.tokenHub;
      } catch {
        throw new BadGatewayException('Verifique CNPJ e e-mail no painel antes de repetir. Se a loja já existe, escolha Vincular loja existente.');
      }
    }
    try {
      const { data } = await firstValueFrom(this.http.get(
        `/stores/${cnpj}/software-houses/${sh}/token`, { headers, params: { notEncoded: true } },
      ));
      if (!data?.accessToken || !data.refreshToken) throw new Error();
      await this.check(data.accessToken);
      const record = { cnpj, empresaId: profile.id, usuario_id: user, active: store ? store.active : 1, token_api,
        accessToken: data.accessToken, refreshToken: data.refreshToken, plugId, tokenHub, updatedAt: new Date() };
      if (store) await db.plugmarket_loja_config.update({ where: { id: store.id }, data: record });
      else await db.plugmarket_loja_config.create({ data: { ...record, sync_stock: false, sync_price: false } });
    } catch {
      throw new BadGatewayException(action === 'create'
        ? 'Loja criada no HUB. Confira o acesso no painel e use Vincular loja existente para concluir.'
        : 'Vínculo não concluído. Confira a loja, a autorização da software house e a configuração local.');
    }
    return { message: store && !store.active ? 'Credenciais renovadas. A integração continua pausada.' : 'Loja vinculada e catálogo acessível.', plugId };
  }

  private async check(token: string) {
    try {
      const { data } = await firstValueFrom(this.http.get('/products', {
        headers: { Authorization: 'Bearer ' + token }, params: { _page: 1, size: 1 },
      }));
      if (!data || typeof data !== 'object' || data.error_status) throw new Error();
    } catch {
      throw new BadGatewayException('Falha ao consultar o catálogo. Verifique o ambiente e as credenciais.');
    }
  }
}
