import { HttpService } from "@nestjs/axios";
import { Injectable } from "@nestjs/common";
import { TenantService } from "src/prisma/tenants.service";

@Injectable()
export class Plug4MarketAnnouncementsService {

  constructor(
    private readonly httpService: HttpService,
    private readonly tenantService: TenantService,
  ) { }


  async create() {

  }
}