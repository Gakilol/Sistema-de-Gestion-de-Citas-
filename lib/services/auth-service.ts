import { prisma } from '@/lib/db';
import { verifyPassword } from '@/lib/hash';
import { signToken, signRefreshToken } from '@/lib/jwt';
import { loginSchema } from '@/lib/validation/auth-schemas';
import { FOUNDER_NEGOCIO_ID } from '@/lib/tenant/constants';
import { z } from 'zod';

export class AuthService {
  static async login(credentials: z.infer<typeof loginSchema>) {
    const validCredentials = loginSchema.parse(credentials);

    const employee = await prisma.empleado.findUnique({
      where: { correo: validCredentials.email },
      include: {
        negocio: {
          select: {
            id: true,
            slug: true,
            nombre: true,
            subtitulo: true,
            tipoNegocio: true,
            zonaHoraria: true,
            esFundador: true,
            activo: true,
          },
        },
      },
    });

    if (!employee || !employee.activo) {
      throw new Error('Credenciales inválidas o cuenta inactiva');
    }

    if (employee.negocio && !employee.negocio.activo) {
      throw new Error('Este negocio se encuentra suspendido temporalmente');
    }

    const passwordIsValid = await verifyPassword(validCredentials.password, employee.passwordHash);

    if (!passwordIsValid) {
      throw new Error('Credenciales inválidas');
    }

    const negocioId = employee.negocioId || FOUNDER_NEGOCIO_ID;
    const tokenPayload = {
      id: employee.id,
      email: employee.correo,
      rol: employee.rol,
      negocioId,
    };

    const accessToken = await signToken(tokenPayload);
    const refreshToken = await signRefreshToken({ id: employee.id });

    return {
      accessToken,
      refreshToken,
      negocioId,
      negocio: employee.negocio ?? null,
      usuario: {
        id: employee.id,
        nombre: employee.nombre,
        email: employee.correo,
        rol: employee.rol,
        negocioId,
      },
    };
  }
}
