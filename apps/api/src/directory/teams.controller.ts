/**
 * Aurora — equipes e fornecedores (SPEC v0.2 §32 · EPIC-003).
 *
 * A escrita de fornecedor entra junto com a tela que a usar: superfície sem
 * uso é superfície sem teste de uso. A de equipe entrou com a equipe da OS
 * (PF-14 · BL-017): a OS recebe equipe e quem é dela executa e recebe a OS no
 * aparelho, então alguém precisa poder montar a equipe sem mexer no banco.
 */
import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put, Req } from '@nestjs/common';
import {
  createTeam,
  putTeamMember,
  removeTeamMember,
  updateTeam,
  withTenant,
  type Database,
} from '@aurora/db';
import { teamsCreate, teamsPutMember, teamsUpdate } from '@aurora/contracts';
import { parseWith } from '../common/contract-validation';
import { uuidParam } from '../common/params';
import { RequirePermissions } from '../common/permissions.guard';
import { DATABASE } from '../common/tokens';
import type { AuroraRequest } from '../common/context.middleware';

@Controller()
export class TeamsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /**
   * Equipes com quem está dentro e quem está indisponível agora.
   *
   * A disponibilidade vem junto de propósito. A auditoria registrou que, na
   * referência, férias e afastamento não apareciam na hora de atribuir — a
   * pessoa era designada e a descoberta vinha depois, pelo chamado atrasado.
   */
  @Get('teams')
  @RequirePermissions('team.read')
  async teams(@Req() req: AuroraRequest): Promise<{ items: unknown[] }> {
    const ctx = req.auroraContext!;
    const items = await withTenant(this.db, ctx, (s) =>
      s.query(
        `SELECT t.id, t.name, t.code, t.status::text, t.calendar_id, t.lead_membership_id,
                COALESCE(
                  (SELECT json_agg(json_build_object(
                            'membership_id', tm.membership_id,
                            'name',          u.name,
                            'role_in_team',  tm.role_in_team,
                            'skills',        tm.skills,
                            'unavailable_now', EXISTS (
                               SELECT 1 FROM aurora.availability_blocks ab
                                WHERE ab.membership_id = tm.membership_id
                                  AND ab.starts_at <= now() AND ab.ends_at > now()
                            ))
                          ORDER BY u.name)
                     FROM aurora.team_members tm
                     JOIN aurora.memberships m ON m.id = tm.membership_id
                     JOIN aurora.users u       ON u.id = m.user_id
                    WHERE tm.team_id = t.id),
                  '[]'::json
                ) AS members
           FROM aurora.teams t
          WHERE t.deleted_at IS NULL
          ORDER BY t.name`
      )
    );
    return { items };
  }

  @Post('teams')
  @RequirePermissions('team.manage')
  async create(@Req() req: AuroraRequest, @Body() body: unknown): Promise<{ id: string }> {
    const b = parseWith(teamsCreate.body, body);
    const id = await withTenant(this.db, req.auroraContext!, (s) =>
      createTeam(s, { name: b.name, code: b.code ?? null })
    );
    return { id };
  }

  @Patch('teams/:id')
  @RequirePermissions('team.manage')
  async update(
    @Req() req: AuroraRequest,
    @Param('id') id: string,
    @Body() body: unknown
  ): Promise<{ id: string; status: string }> {
    const teamId = uuidParam(id, 'id');
    const b = parseWith(teamsUpdate.body, body);
    return withTenant(this.db, req.auroraContext!, (s) =>
      updateTeam(s, teamId, { name: b.name, code: b.code, status: b.status })
    );
  }

  @Put('teams/:id/members/:membershipId')
  @RequirePermissions('team.manage')
  async putMember(
    @Req() req: AuroraRequest,
    @Param('id') id: string,
    @Param('membershipId') membershipId: string,
    @Body() body: unknown
  ): Promise<{ ok: true }> {
    const teamId = uuidParam(id, 'id');
    const memberId = uuidParam(membershipId, 'membershipId');
    const b = parseWith(teamsPutMember.body, body);
    await withTenant(this.db, req.auroraContext!, (s) => putTeamMember(s, teamId, memberId, b.role_in_team));
    return { ok: true };
  }

  @Delete('teams/:id/members/:membershipId')
  @RequirePermissions('team.manage')
  async removeMember(
    @Req() req: AuroraRequest,
    @Param('id') id: string,
    @Param('membershipId') membershipId: string
  ): Promise<{ ok: true }> {
    const teamId = uuidParam(id, 'id');
    const memberId = uuidParam(membershipId, 'membershipId');
    await withTenant(this.db, req.auroraContext!, (s) => removeTeamMember(s, teamId, memberId));
    return { ok: true };
  }

  @Get('suppliers')
  @RequirePermissions('supplier.read')
  async suppliers(@Req() req: AuroraRequest): Promise<{ items: unknown[] }> {
    const ctx = req.auroraContext!;
    const items = await withTenant(this.db, ctx, (s) =>
      s.query(
        `SELECT id, name, trade_name, tax_id, categories, is_authorized_service,
                email, phone, rating, status::text
           FROM aurora.suppliers
          WHERE deleted_at IS NULL
          ORDER BY name`
      )
    );
    return { items };
  }
}
