import { Controller, UseGuards } from "@nestjs/common";
import { AuthTokenGuard } from "src/auth/guard/auth-token.guard";
import { Roles } from "src/common/decorators/roles.decorator";
import { Role } from "src/common/enums/role.enum";
import { PlugMarketAuthGuard } from "src/common/guards/plug4market-auth.guard";
import { RolesGuard } from "src/common/guards/roles.guard";

@UseGuards(AuthTokenGuard, RolesGuard, PlugMarketAuthGuard)
@Roles(Role.USER)
@Controller('plug4market')
export class Plug4MarketAnnouncementsController {
  
}