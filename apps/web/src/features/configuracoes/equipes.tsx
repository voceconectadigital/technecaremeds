/**
 * Aurora — equipes (BL-017 · PF-14).
 *
 * A OS recebe uma equipe, e quem é dela executa a OS e a recebe no aplicativo
 * de campo. Sem esta tela, equipe só nascia pelo banco. O mínimo para o
 * administrador se virar sozinho: criar, renomear, ativar e desativar, incluir
 * e retirar pessoas. Cobertura, calendário e habilidades ficam para quando
 * houver quem os use.
 *
 * Quem tem `team.manage` edita; quem tem só `team.read` vê. Incluir pessoa usa
 * a lista de usuários, que é de quem tem `organization.manage_members`. Esconder
 * o botão é conveniência — quem nega é o servidor.
 */
import { useState } from 'react';
import { Pencil, Plus, UserMinus, UserPlus, Users } from 'lucide-react';
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  SkeletonList,
  StatusChip,
  useToast,
} from '@aurora/ui';
import {
  membersList,
  teamsCreate,
  teamsList,
  teamsPutMember,
  teamsRemoveMember,
  teamsUpdate,
  type Member,
  type Team,
} from '@aurora/contracts';
import { ApiError, useApiMutation, useApiQuery, usePermissions } from '@aurora/app-kit';
import { AppShell } from '../../shell/app-shell';
import { AlternadorDeConfiguracoes } from './alternador';

export function EquipesPage() {
  const { can } = usePermissions();
  const gerencia = can('team.manage');
  const [criando, setCriando] = useState(false);
  const { data, isLoading } = useApiQuery(teamsList) as {
    data: { items: Team[] } | undefined;
    isLoading: boolean;
  };
  const equipes = data?.items ?? [];

  return (
    <AppShell
      title="Equipes"
      subtitle="Quem é da equipe executa as OS dela e as recebe no aplicativo de campo, dentro do próprio acesso a clientes e setores."
      breadcrumbs={[{ label: 'Configurações', href: '/configuracoes' }, { label: 'Equipes' }]}
      actions={
        gerencia ? (
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCriando(true)}>
            Nova equipe
          </Button>
        ) : undefined
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <AlternadorDeConfiguracoes />
      </div>
      {isLoading ? (
        <SkeletonList label="Carregando as equipes" />
      ) : equipes.length === 0 ? (
        <EmptyState
          icon={<Users className="size-5" />}
          title="Nenhuma equipe"
          description="Monte uma equipe para distribuir OS a um grupo, e não só a uma pessoa."
          action={
            gerencia ? (
              <Button variant="primary" onClick={() => setCriando(true)}>
                Criar a primeira equipe
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {equipes.map((e) => (
            <CartaoDaEquipe key={e.id} equipe={e} gerencia={gerencia} />
          ))}
        </div>
      )}
      {criando && <DialogoDaEquipe onFechar={() => setCriando(false)} />}
    </AppShell>
  );
}

function erroDaApi(toast: ReturnType<typeof useToast>, titulo: string) {
  return (e: ApiError) => toast.error(titulo, e.problem.message);
}

export function CartaoDaEquipe({ equipe, gerencia }: { equipe: Team; gerencia: boolean }) {
  const toast = useToast();
  const { can } = usePermissions();
  const [editando, setEditando] = useState(false);
  const [incluindo, setIncluindo] = useState(false);
  const ativa = equipe.status === 'active';
  const situacao = useApiMutation(teamsUpdate, {
    invalidates: [teamsList],
    onSuccess: () => toast.success(ativa ? 'Equipe desativada' : 'Equipe reativada'),
    onError: erroDaApi(toast, 'Não foi possível mudar a situação da equipe'),
  });
  const retirar = useApiMutation(teamsRemoveMember, {
    invalidates: [teamsList],
    onSuccess: () => toast.success('Pessoa retirada da equipe', 'Ela deixa de executar as OS da equipe.'),
    onError: erroDaApi(toast, 'Não foi possível retirar a pessoa'),
  });

  return (
    <Card>
      {/* `<Card>` descarta aria-label: o rótulo fica na seção. */}
      <section aria-label={`Equipe ${equipe.name}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-text">{equipe.name}</h2>
            <p className="text-xs text-subtle">{equipe.code ? `Código ${equipe.code}` : 'Sem código'}</p>
          </div>
          <StatusChip
            tone={ativa ? 'good' : 'neutral'}
            size="sm"
            hint={ativa ? 'Recebe OS nova' : 'Não recebe OS nova; as que já tem continuam com ela'}
          >
            {ativa ? 'Ativa' : 'Inativa'}
          </StatusChip>
        </div>

        <ul className="mt-3 space-y-1" aria-label={`Integrantes de ${equipe.name}`}>
          {equipe.members.length === 0 && <li className="text-sm text-subtle">Ninguém na equipe ainda.</li>}
          {equipe.members.map((m) => (
            <li key={m.membership_id} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 truncate">
                {m.name}
                {m.role_in_team === 'lead' && <span className="ml-1 text-xs text-subtle">(líder)</span>}
                {m.unavailable_now && <span className="ml-1 text-xs text-warn">· indisponível agora</span>}
              </span>
              {gerencia && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Retirar ${m.name} da equipe`}
                  icon={<UserMinus className="size-4" />}
                  loading={
                    retirar.isPending &&
                    (retirar.variables?.params as { membershipId?: string } | undefined)?.membershipId ===
                      m.membership_id
                  }
                  onClick={() => retirar.mutate({ params: { id: equipe.id, membershipId: m.membership_id } })}
                >
                  Retirar
                </Button>
              )}
            </li>
          ))}
        </ul>

        {gerencia && (
          <div className="mt-4 flex flex-wrap gap-2">
            {can('organization.manage_members') && (
              <Button size="sm" icon={<UserPlus className="size-4" />} onClick={() => setIncluindo(true)}>
                Incluir pessoa
              </Button>
            )}
            <Button size="sm" icon={<Pencil className="size-4" />} onClick={() => setEditando(true)}>
              Editar
            </Button>
            <Button
              size="sm"
              loading={situacao.isPending}
              onClick={() =>
                situacao.mutate({
                  params: { id: equipe.id },
                  body: { status: ativa ? 'inactive' : 'active' },
                })
              }
            >
              {ativa ? 'Desativar' : 'Reativar'}
            </Button>
          </div>
        )}
      </section>
      {editando && <DialogoDaEquipe equipe={equipe} onFechar={() => setEditando(false)} />}
      {incluindo && <DialogoIncluir equipe={equipe} onFechar={() => setIncluindo(false)} />}
    </Card>
  );
}

/** Criar (sem `equipe`) ou editar nome e código. */
export function DialogoDaEquipe({ equipe, onFechar }: { equipe?: Team; onFechar: () => void }) {
  const toast = useToast();
  const [nome, setNome] = useState(equipe?.name ?? '');
  const [codigo, setCodigo] = useState(equipe?.code ?? '');
  const criar = useApiMutation(teamsCreate, {
    invalidates: [teamsList],
    onSuccess: () => {
      toast.success('Equipe criada', 'Inclua as pessoas e ela já pode receber OS.');
      onFechar();
    },
    onError: erroDaApi(toast, 'Não foi possível criar a equipe'),
  });
  const editar = useApiMutation(teamsUpdate, {
    invalidates: [teamsList],
    onSuccess: () => {
      toast.success('Equipe atualizada');
      onFechar();
    },
    onError: erroDaApi(toast, 'Não foi possível salvar a equipe'),
  });
  const nomeValido = nome.trim().length >= 2;
  const salvar = () => {
    const code = codigo.trim() || null;
    if (equipe) editar.mutate({ params: { id: equipe.id }, body: { name: nome.trim(), code } });
    else criar.mutate({ body: { name: nome.trim(), code } });
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onFechar()}
      title={equipe ? 'Editar equipe' : 'Nova equipe'}
      description="O nome não se repete na organização. A equipe nasce ativa e vazia."
      footer={
        <>
          <Button onClick={onFechar}>Cancelar</Button>
          <Button
            variant="primary"
            disabled={!nomeValido}
            loading={criar.isPending || editar.isPending}
            onClick={salvar}
          >
            Salvar
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Nome">
          <Input value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} />
        </Field>
        <Field label="Código (opcional)">
          <Input value={codigo} maxLength={40} onChange={(e) => setCodigo(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

/** Só usuário da equipe interna, ativo ou convidado, e que ainda não está nela. */
function DialogoIncluir({ equipe, onFechar }: { equipe: Team; onFechar: () => void }) {
  const toast = useToast();
  const [pessoa, setPessoa] = useState('');
  const [funcao, setFuncao] = useState<'member' | 'lead'>('member');
  const { data, isLoading } = useApiQuery(membersList) as {
    data: { items: Member[] } | undefined;
    isLoading: boolean;
  };
  const dentro = new Set(equipe.members.map((m) => m.membership_id));
  const candidatos = (data?.items ?? []).filter(
    (m) =>
      m.seat_type === 'staff' &&
      (m.status === 'active' || m.status === 'invited') &&
      !dentro.has(m.membership_id)
  );
  const incluir = useApiMutation(teamsPutMember, {
    invalidates: [teamsList],
    onSuccess: () => {
      toast.success('Pessoa incluída', 'Ela passa a executar as OS da equipe.');
      onFechar();
    },
    onError: erroDaApi(toast, 'Não foi possível incluir a pessoa'),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onFechar()}
      title={`Incluir em ${equipe.name}`}
      description="Quem entra executa as OS da equipe e as recebe no aplicativo de campo, só nos clientes e setores a que já tem acesso."
      footer={
        <>
          <Button onClick={onFechar}>Cancelar</Button>
          <Button
            variant="primary"
            disabled={!pessoa}
            loading={incluir.isPending}
            onClick={() =>
              incluir.mutate({
                params: { id: equipe.id, membershipId: pessoa },
                body: { role_in_team: funcao },
              })
            }
          >
            Incluir
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Pessoa">
          <Select value={pessoa} onChange={(e) => setPessoa(e.target.value)} disabled={isLoading}>
            <option value="">Escolha…</option>
            {candidatos.map((m) => (
              <option key={m.membership_id} value={m.membership_id}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Função na equipe">
          <Select value={funcao} onChange={(e) => setFuncao(e.target.value as 'member' | 'lead')}>
            <option value="member">Integrante</option>
            <option value="lead">Líder</option>
          </Select>
        </Field>
      </div>
    </Dialog>
  );
}
