import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import jwtConfig from './config/jwt.config';
import { ConfigType } from '@nestjs/config';
import { HelperPayloadDto } from './dto/helper-payload.dto';
import { HttpException, HttpStatus } from '@nestjs/common';
import { Role } from 'src/common/enums/role.enum';
import { AuthAdminDto } from './dto/auth-admin.dto';
import { RegisterAdminDto } from './dto/register-admin.dto';
import { MasterUserService } from 'src/master-user/master-user.service';
import { HashingServiceProtocol } from './hash/hashing.service';

@Injectable()
export class AuthService {
  constructor(
    @Inject(jwtConfig.KEY)
    private readonly jwtConfiguration: ConfigType<typeof jwtConfig>,
    private readonly jwtService: JwtService,
    @Inject(forwardRef(() => MasterUserService))
    private readonly masterUserService: MasterUserService,
    private readonly hashingService: HashingServiceProtocol,
  ) {}

  public async loginAdmin(authAdminDto: AuthAdminDto) {
    const user = await this.masterUserService.findUserByEmail(authAdminDto.email);

    if (!user) {
      throw new HttpException('Usuário não encontrado', HttpStatus.NOT_FOUND);
    }

    if (user.role !== Role.SUPER_ADMIN || !await this.hashingService.compare(authAdminDto.password, user.password)) {
      throw new HttpException('Senha incorreta', HttpStatus.BAD_REQUEST);
    }

    const { accessToken, refreshToken } = await this.generateTokens({
      id: user.id,
      role: Role.SUPER_ADMIN,
    });

    await this.masterUserService.updateRefreshToken(user.id, refreshToken);

    return {
      user: { id: user.id, role: user.role, email: user.email },
      accessToken,
      refreshToken,
    };
  }

  public async logoutAdmin(userId: number) {
    await this.masterUserService.updateRefreshToken(userId, "");
    return {
      message: "Logout realizado com sucesso",
    };
  }

  public async registerSuperAdmin(registerAdminDto: RegisterAdminDto) {
    if (!registerAdminDto.email) {
      throw new HttpException('Email é obrigatório', HttpStatus.BAD_REQUEST);
    }

    const existingUser = await this.masterUserService.findUserByEmail(registerAdminDto.email).catch(() => null);

    if (existingUser) {
      throw new HttpException('Usuário já existe', HttpStatus.BAD_REQUEST);
    }

    const newUser = await this.masterUserService.createUser(registerAdminDto);

    const { accessToken, refreshToken } = await this.generateTokens({
      id: newUser.id,
      role: Role.SUPER_ADMIN,
    });

    await this.masterUserService.updateRefreshToken(newUser.id, refreshToken);

    return {
      user: newUser,
      accessToken,
      refreshToken,
    };
  }

  async generateToken(payload: HelperPayloadDto) {
    const token = await this.jwtService.signAsync(
      {
        sub: payload.id,
        role: payload.role,
      },
      {
        secret: this.jwtConfiguration.secret,
        expiresIn: this.jwtConfiguration.jwtTtl as any,
        issuer: this.jwtConfiguration.issuer,
        audience: this.jwtConfiguration.audience,
      },
    );
    return token;
  }

  async generateTokens(payload: HelperPayloadDto) {
    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        {
          sub: payload.id,
          role: payload.role,
        },
        {
          secret: this.jwtConfiguration.secret,
          expiresIn: '1d',
          issuer: this.jwtConfiguration.issuer,
          audience: this.jwtConfiguration.audience,
        },
      ),
      this.jwtService.signAsync(
        {
          sub: payload.id,
          role: payload.role,
        },
        {
          secret: this.jwtConfiguration.secret,
          expiresIn: '7d',
          issuer: this.jwtConfiguration.issuer,
          audience: this.jwtConfiguration.audience,
        },
      ),
    ]);

    return {
      accessToken,
      refreshToken,
    };
  }
}
