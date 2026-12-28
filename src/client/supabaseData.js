import { supabase } from '/src/supabaseClient.js';

function isMissingSchemaError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return code === 'PGRST205' || code === '42P01' || msg.includes('could not find the table') || msg.includes('does not exist');
}

function isMissingColumnError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return code === 'PGRST204' || code === '42703' || msg.includes('file_path') && msg.includes('column') || msg.includes('file_name') && msg.includes('column');
}

function assertOk(result, fallbackMessage) {
  if (result.error) {
    if (isMissingSchemaError(result.error)) {
      throw new Error('Supabase tables are not created yet. Run database/01_schema.sql in your Supabase SQL Editor first.');
    }
    throw new Error(result.error.message || fallbackMessage);
  }
  return result.data;
}

function mapWorkspaceRow(row, fallbackBizName) {
  return {
    id: row.id,
    name: row.name || fallbackBizName || 'ABLE Heat Engineering',
    tpl: 'General company',
    state: row.home_state || '33',
    gstin: row.gstin || '',
    pan: row.pan || '',
    tan: row.tan || '',
    basis: row.basis || 'Accrual',
    gstRates: Array.isArray(row.gst_rates) && row.gst_rates.length ? row.gst_rates : [0, 5, 18, 40],
    gstins: Array.isArray(row.extra_gstins) ? row.extra_gstins : [],
    tdsCfg: row.tds_cfg && typeof row.tds_cfg === 'object' ? row.tds_cfg : {},
    lock: row.lock_date || '',
    sheetUrl: row.sheet_url || '',
    sheetAuto: !!row.sheet_auto,
    sheetLastSync: row.sheet_last_sync || undefined,
    sheetLastError: row.sheet_last_error || '',
    sheetLastCounts: row.sheet_last_counts || undefined,
    billing: row.billing && typeof row.billing === 'object'
      ? row.billing
      : { plan: '', cycle: 'Monthly', status: 'Active', provider: '' },
    alerts: row.alerts && typeof row.alerts === 'object'
      ? row.alerts
      : { cashMin: 0, overdueDays: 30, weeklySummary: false }
  };
}

function normAcctType(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'A' || s === 'L' || s === 'Q' || s === 'I' || s === 'E') return s;
  if (s === 'ASSET' || s === 'ASSETS') return 'A';
  if (s === 'LIABILITY' || s === 'LIABILITIES') return 'L';
  if (s === 'EQUITY' || s === 'CAPITAL') return 'Q';
  if (s === 'INCOME' || s === 'REVENUE') return 'I';
  if (s === 'EXPENSE' || s === 'EXPENSES') return 'E';
  return s || 'U';
}

function normIsoDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const dmy = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return s;
}

function mapAccountRow(row) {
  return {
    id: row.id,
    code: String(row.code ?? '').trim(),
    name: String(row.name || '').trim(),
    type: normAcctType(row.account_type),
    sys: !!row.is_system,
    on: row.is_active !== false
  };
}

function mapVoucherRow(row) {
  const rawLines = Array.isArray(row.lines) ? row.lines : [];
  const normLines = rawLines.map((l) => ({
    ...l,
    c: String(l && l.c != null ? l.c : (l && l.code != null ? l.code : '')).trim(),
    dr: Number.isFinite(Number(l && l.dr)) ? Math.round(Number(l.dr)) : 0,
    cr: Number.isFinite(Number(l && l.cr)) ? Math.round(Number(l.cr)) : 0
  }));
  return {
    id: row.id,
    no: String(row.entry_no || '').trim(),
    date: normIsoDate(row.entry_date),
    type: String(row.entry_type || 'JOURNAL').trim().toUpperCase(),
    party: row.party || '',
    gstin: row.gstin || '',
    pos: row.pos || '',
    narr: row.narration || '',
    lines: normLines,
    meta: row.meta && typeof row.meta === 'object' ? row.meta : {},
    k: row.party_kind || undefined,
    ka: Number(row.party_amount || 0),
    due: row.due_date || '',
    inv: row.invoice_no || '',
    autoRev: row.auto_reverse_date || '',
    att: row.attachment_ref || '',
    src: row.source || '',
    ref: row.import_ref || '',
    total: Number.isFinite(Number(row.total_paise)) ? Number(row.total_paise) : 0,
    status: String(row.status || 'POSTED').trim().toUpperCase(),
    revBy: row.rev_by || undefined,
    revOf: row.rev_of || undefined,
    by: row.created_by_name || '',
    at: row.created_at ? Date.parse(row.created_at) : Date.now()
  };
}

function mapDraftRow(row) {
  const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
  return {
    ...payload,
    id: row.id,
    kind: row.kind || payload.kind || 'VOUCHER',
    status: 'DRAFT',
    by: row.updated_by || payload.by || '',
    updatedAt: row.updated_at ? Date.parse(row.updated_at) : Date.now()
  };
}

export const supabaseData = {
  // ---------------- LOAD USER DATA ----------------
  async loadWorkspaceData(user, defaultAccounts = []) {
    const authUserId = user.id;
    let userId = authUserId;
    let currentRole = 'OWNER';
    let isInvitedMember = false;
    const ALLOWED_MEMBER_ROLES = new Set(['ADMIN', 'BOOKKEEPER', 'ACCOUNTANT', 'VIEWER']);
    const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
    const meta = user.user_metadata || {};
    const displayName = [meta.first_name, meta.last_name].filter(Boolean).join(' ').trim()
      || meta.full_name
      || (email ? email.split('@')[0] : 'User');
    const defaultBizName = meta.business_name || 'ABLE Heat Engineering';

    if (email) {
      const escapedEmail = email.replace(/[\\%_]/g, '\\$&');
      const inviteRes = await supabase
        .from('team_members')
        .select('id, user_id, member_name, member_email, role, is_primary_owner, created_at, updated_at')
        .ilike('member_email', escapedEmail)
        .eq('is_primary_owner', false)
        .order('updated_at', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(20);
      if (inviteRes.error && !isMissingSchemaError(inviteRes.error)) {
        throw new Error('Unable to verify your assigned role (' + (inviteRes.error.message || 'database error') + ').');
      }
      if (!inviteRes.error && Array.isArray(inviteRes.data) && inviteRes.data.length > 0) {
        const exactMatches = inviteRes.data.filter(
          (row) => row && String(row.member_email || '').trim().toLowerCase() === email && !row.is_primary_owner
        );
        const externalInvite = exactMatches.find(
          (row) => row.user_id && row.user_id !== authUserId && ALLOWED_MEMBER_ROLES.has(String(row.role || '').trim().toUpperCase())
        );
        const selfMemberRow = exactMatches.find(
          (row) => row.user_id === authUserId && ALLOWED_MEMBER_ROLES.has(String(row.role || '').trim().toUpperCase())
        );
        const chosen = externalInvite || selfMemberRow || null;
        if (chosen) {
          userId = chosen.user_id;
          currentRole = String(chosen.role).trim().toUpperCase();
          isInvitedMember = true;
        }
      }
    }

    const wsRes = await supabase
      .from('workspaces')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (wsRes.error) {
      if (isMissingSchemaError(wsRes.error)) {
        return {
          schemaReady: false,
          ownerId: userId,
          currentRole,
          workspace: mapWorkspaceRow({}, defaultBizName),
          acc: defaultAccounts,
          entries: [],
          drafts: [],
          par: [],
          bank: [],
          rules: [],
          rec: [],
          g2b: [],
          imports: [],
          privateTpls: [],
          team: [{ id: userId, name: displayName, email, r: currentRole, isPrimaryOwner: !isInvitedMember }],
          audit: []
        };
      }
      throw new Error(wsRes.error.message || 'Unable to load workspace settings.');
    }

    let workspaceRow = wsRes.data;
    if (!workspaceRow && isInvitedMember) {
      throw new Error('The workspace for your assigned role (' + currentRole + ') could not be accessed. Ask the workspace owner to run database/02_team_rls.sql (and database/03_email_verification_rls.sql) in Supabase.');
    }
    if (!workspaceRow) {
      const inserted = assertOk(
        await supabase
          .from('workspaces')
          .insert({ user_id: userId, name: defaultBizName })
          .select('*')
          .single(),
        'Unable to initialize workspace.'
      );
      workspaceRow = inserted;

      if (defaultAccounts.length) {
        assertOk(
          await supabase.from('chart_of_accounts').insert(
            defaultAccounts.map((a) => ({
              user_id: userId,
              code: String(a.code),
              name: String(a.name),
              account_type: a.type,
              is_system: !!a.sys,
              is_active: a.on !== false
            }))
          ),
          'Unable to initialize default Chart of Accounts.'
        );
      }

      if (email) {
        assertOk(
          await supabase.from('team_members').insert({
            user_id: userId,
            member_name: displayName,
            member_email: email,
            role: 'OWNER',
            is_primary_owner: true
          }),
          'Unable to initialize workspace owner.'
        );
      }
    }

    const [
      accRes,
      vouchersRes,
      draftsRes,
      partiesRes,
      bankRes,
      rulesRes,
      recRes,
      g2bRes,
      importsRes,
      tplRes,
      teamRes,
      auditRes
    ] = await Promise.all([
      supabase.from('chart_of_accounts').select('*').eq('user_id', userId).order('code', { ascending: true }),
      supabase.from('vouchers').select('*').eq('user_id', userId).order('entry_date', { ascending: true }).order('created_at', { ascending: true }),
      supabase.from('voucher_drafts').select('*').eq('user_id', userId).order('updated_at', { ascending: false }),
      supabase.from('parties').select('*').eq('user_id', userId).order('name', { ascending: true }),
      supabase.from('bank_transactions').select('*').eq('user_id', userId).order('tx_date', { ascending: true }),
      supabase.from('bank_rules').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
      supabase.from('recurring_schedules').select('*').eq('user_id', userId).order('next_date', { ascending: true }),
      supabase.from('gstr2b_records').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
      supabase.from('import_batches').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
      supabase.from('coa_templates').select('*').eq('user_id', userId).order('name', { ascending: true }),
      supabase.from('team_members').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
      supabase.from('audit_logs').select('*').eq('user_id', userId).order('created_at', { ascending: true })
    ]);

    const accRows = assertOk(accRes, 'Unable to load chart of accounts.');
    const voucherRows = assertOk(vouchersRes, 'Unable to load vouchers.');
    const draftRows = assertOk(draftsRes, 'Unable to load drafts.');
    const partyRows = assertOk(partiesRes, 'Unable to load parties.');
    const bankRows = assertOk(bankRes, 'Unable to load bank transactions.');
    const ruleRows = assertOk(rulesRes, 'Unable to load bank rules.');
    const recRows = assertOk(recRes, 'Unable to load recurring schedules.');
    const g2bRows = assertOk(g2bRes, 'Unable to load GSTR-2B records.');
    const importRows = assertOk(importsRes, 'Unable to load import batches.');
    const tplRows = assertOk(tplRes, 'Unable to load templates.');
    const teamRows = teamRes.error && isInvitedMember ? [] : assertOk(teamRes, 'Unable to load team members.');
    const auditRows = auditRes.error && !['OWNER', 'ADMIN'].includes(currentRole) ? [] : assertOk(auditRes, 'Unable to load audit logs.');

    if (!isInvitedMember && email && !teamRows.some((m) => m.is_primary_owner || String(m.member_email || '').trim().toLowerCase() === email)) {
      const ownerRow = assertOk(
        await supabase
          .from('team_members')
          .insert({
            user_id: userId,
            member_name: displayName,
            member_email: email,
            role: 'OWNER',
            is_primary_owner: true
          })
          .select('*')
          .single(),
        'Unable to sync workspace owner.'
      );
      teamRows.unshift(ownerRow);
    }

    return {
      schemaReady: true,
      ownerId: userId,
      currentRole,
      workspace: mapWorkspaceRow(workspaceRow, defaultBizName),
      acc: accRows.map(mapAccountRow),
      entries: voucherRows.map(mapVoucherRow),
      drafts: draftRows.map(mapDraftRow),
      par: partyRows.map((r) => ({ id: r.id, name: r.name, gstin: r.gstin || '', kind: r.kind })),
      bank: bankRows.map((r) => ({
        id: r.id,
        k: r.line_key,
        ac: r.account_code,
        date: r.tx_date,
        desc: r.description || '',
        amt: Number(r.amount_paise),
        m: r.matched_entry_id || null,
        filePath: r.file_path || '',
        fileName: r.file_name || ''
      })),
      rules: ruleRows.map((r) => ({ id: r.id, k: r.keyword, c: r.account_code })),
      rec: recRows.map((r) => ({
        id: r.id,
        name: r.name,
        every: r.frequency,
        next: r.next_date,
        dr: r.debit_code,
        cr: r.credit_code,
        amt: String(r.amount)
      })),
      g2b: g2bRows.map((r) => ({
        id: r.id,
        g: r.supplier_gstin || '',
        n: r.invoice_no || '',
        tx: Number(r.taxable_paise || 0),
        tax: Number(r.tax_paise || 0),
        filePath: r.file_path || '',
        fileName: r.file_name || ''
      })),
      imports: importRows.map((r) => ({
        id: r.id,
        h: r.file_hash,
        ids: Array.isArray(r.entry_ids) ? r.entry_ids : [],
        undone: !!r.undone,
        filePath: r.file_path || '',
        fileName: r.file_name || '',
        at: r.created_at ? Date.parse(r.created_at) : Date.now()
      })),
      privateTpls: tplRows.map((r) => ({
        id: r.id,
        name: r.name,
        spec: r.spec,
        savedAt: r.updated_at ? Date.parse(r.updated_at) : Date.now()
      })),
      team: teamRows.map((r) => ({
        id: r.id,
        name: r.member_name,
        email: r.member_email,
        r: r.role,
        isPrimaryOwner: !!r.is_primary_owner
      })),
      audit: auditRows.map((r) => ({
        id: r.id,
        at: r.created_at ? Date.parse(r.created_at) : Date.now(),
        by: r.actor_name,
        a: r.action,
        e: r.entity_type,
        entityId: r.entity_ref || '',
        before: r.before_state,
        after: r.after_state
      }))
    };
  },

  // ---------------- CREATE ITEMS ----------------
  async createAccount(userId, account) {
    const row = assertOk(
      await supabase
        .from('chart_of_accounts')
        .insert({
          user_id: userId,
          code: String(account.code),
          name: String(account.name),
          account_type: account.type,
          is_system: !!account.sys,
          is_active: account.on !== false
        })
        .select('*')
        .single(),
      'Unable to save account.'
    );
    return mapAccountRow(row);
  },

  async createVoucher(userId, entry, createdByName) {
    const row = assertOk(
      await supabase
        .from('vouchers')
        .insert({
          id: entry.id,
          user_id: userId,
          entry_no: entry.no,
          entry_date: entry.date,
          entry_type: entry.type,
          party: entry.party || '',
          gstin: entry.gstin || '',
          pos: entry.pos || '',
          narration: entry.narr || '',
          lines: entry.lines || [],
          meta: entry.meta || {},
          party_kind: entry.k || null,
          party_amount: Number(entry.ka || 0),
          due_date: entry.due || '',
          invoice_no: entry.inv || '',
          auto_reverse_date: entry.autoRev || '',
          attachment_ref: entry.att || '',
          source: entry.src || '',
          import_ref: entry.ref || '',
          total_paise: Number(entry.total || 0),
          status: entry.status || 'POSTED',
          rev_by: entry.revBy || null,
          rev_of: entry.revOf || null,
          created_by_name: createdByName || ''
        })
        .select('*')
        .single(),
      'Unable to save voucher.'
    );
    return mapVoucherRow(row);
  },

  async saveDraft(userId, draft, isUpdate) {
    const { id, kind, updatedAt, status, by, ...rest } = draft;
    if (isUpdate && id) {
      const row = assertOk(
        await supabase
          .from('voucher_drafts')
          .update({
            kind: kind || 'VOUCHER',
            payload: rest,
            updated_by: by || ''
          })
          .eq('id', id)
          .eq('user_id', userId)
          .select('*')
          .single(),
        'Unable to update draft.'
      );
      return mapDraftRow(row);
    }
    const row = assertOk(
      await supabase
        .from('voucher_drafts')
        .insert({
          user_id: userId,
          kind: kind || 'VOUCHER',
          payload: rest,
          updated_by: by || ''
        })
        .select('*')
        .single(),
      'Unable to save draft.'
    );
    return mapDraftRow(row);
  },

  async createParty(userId, party) {
    const row = assertOk(
      await supabase
        .from('parties')
        .upsert(
          {
            user_id: userId,
            name: party.name,
            gstin: party.gstin || '',
            kind: party.kind
          },
          { onConflict: 'user_id,name' }
        )
        .select('*')
        .single(),
      'Unable to save party.'
    );
    return { id: row.id, name: row.name, gstin: row.gstin || '', kind: row.kind };
  },

  async createBankTransactions(userId, rows) {
    if (!rows.length) return [];
    const buildPayload = (includeFiles) => rows.map((r) => ({
      user_id: userId,
      line_key: r.k,
      account_code: String(r.ac),
      tx_date: r.date,
      description: r.desc || '',
      amount_paise: Number(r.amt),
      matched_entry_id: r.m || null,
      ...(includeFiles ? { file_path: r.filePath || '', file_name: r.fileName || '' } : {})
    }));
    let res = await supabase.from('bank_transactions').insert(buildPayload(true)).select('*');
    if (res.error && isMissingColumnError(res.error)) {
      res = await supabase.from('bank_transactions').insert(buildPayload(false)).select('*');
    }
    const data = assertOk(res, 'Unable to save imported bank lines.');
    return data.map((r) => ({
      id: r.id,
      k: r.line_key,
      ac: r.account_code,
      date: r.tx_date,
      desc: r.description || '',
      amt: Number(r.amount_paise),
      m: r.matched_entry_id || null,
      filePath: r.file_path || '',
      fileName: r.file_name || ''
    }));
  },

  async createBankRule(userId, rule) {
    const row = assertOk(
      await supabase
        .from('bank_rules')
        .insert({
          user_id: userId,
          keyword: rule.k,
          account_code: String(rule.c)
        })
        .select('*')
        .single(),
      'Unable to save bank rule.'
    );
    return { id: row.id, k: row.keyword, c: row.account_code };
  },

  async createRecurringSchedule(userId, rec) {
    const row = assertOk(
      await supabase
        .from('recurring_schedules')
        .insert({
          user_id: userId,
          name: rec.name,
          frequency: rec.every,
          next_date: rec.next,
          debit_code: String(rec.dr),
          credit_code: String(rec.cr),
          amount: Number(rec.amt)
        })
        .select('*')
        .single(),
      'Unable to save recurring schedule.'
    );
    return {
      id: row.id,
      name: row.name,
      every: row.frequency,
      next: row.next_date,
      dr: row.debit_code,
      cr: row.credit_code,
      amt: String(row.amount)
    };
  },

  async replaceGstr2bRecords(userId, records, fileMeta = null) {
    assertOk(
      await supabase.from('gstr2b_records').delete().eq('user_id', userId),
      'Unable to clear previous GSTR-2B records.'
    );
    if (!records.length) return [];
    const buildPayload = (includeFiles) => records.map((r) => ({
      user_id: userId,
      supplier_gstin: r.g || '',
      invoice_no: r.n || '',
      taxable_paise: Number(r.tx || 0),
      tax_paise: Number(r.tax || 0),
      ...(includeFiles ? {
        file_path: (fileMeta && fileMeta.path) || r.filePath || '',
        file_name: (fileMeta && fileMeta.name) || r.fileName || ''
      } : {})
    }));
    let res = await supabase.from('gstr2b_records').insert(buildPayload(true)).select('*');
    if (res.error && isMissingColumnError(res.error)) {
      res = await supabase.from('gstr2b_records').insert(buildPayload(false)).select('*');
    }
    const data = assertOk(res, 'Unable to save GSTR-2B records.');
    return data.map((r) => ({
      id: r.id,
      g: r.supplier_gstin || '',
      n: r.invoice_no || '',
      tx: Number(r.taxable_paise || 0),
      tax: Number(r.tax_paise || 0),
      filePath: r.file_path || '',
      fileName: r.file_name || ''
    }));
  },

  async createImportBatch(userId, batch) {
    const basePayload = {
      user_id: userId,
      file_hash: batch.h,
      entry_ids: batch.ids || [],
      undone: !!batch.undone
    };
    const payload = batch.id ? { id: batch.id, ...basePayload } : basePayload;
    let res = await supabase
      .from('import_batches')
      .insert({ ...payload, file_path: batch.filePath || '', file_name: batch.fileName || '' })
      .select('*')
      .single();
    if (res.error && isMissingColumnError(res.error)) {
      res = await supabase.from('import_batches').insert(payload).select('*').single();
    }
    const row = assertOk(res, 'Unable to save import batch.');
    return {
      id: row.id,
      h: row.file_hash,
      ids: Array.isArray(row.entry_ids) ? row.entry_ids : [],
      undone: !!row.undone,
      filePath: row.file_path || '',
      fileName: row.file_name || '',
      at: row.created_at ? Date.parse(row.created_at) : Date.now()
    };
  },

  async upsertCoaTemplate(userId, template) {
    const row = assertOk(
      await supabase
        .from('coa_templates')
        .upsert(
          {
            user_id: userId,
            name: template.name,
            spec: template.spec
          },
          { onConflict: 'user_id,name' }
        )
        .select('*')
        .single(),
      'Unable to save COA template.'
    );
    return {
      id: row.id,
      name: row.name,
      spec: row.spec,
      savedAt: row.updated_at ? Date.parse(row.updated_at) : Date.now()
    };
  },

  async createTeamMember(userId, member) {
    const cleanName = String(member.name || '').trim();
    const cleanEmail = String(member.email || '').trim().toLowerCase();
    const cleanRole = String(member.role || '').trim().toUpperCase();
    const res = await supabase
      .from('team_members')
      .insert({
        user_id: userId,
        member_name: cleanName,
        member_email: cleanEmail,
        role: cleanRole,
        is_primary_owner: false
      })
      .select('*')
      .single();
    if (res.error) {
      if (String(res.error.code || '') === '23505') {
        throw new Error('This email already has a role in this workspace.');
      }
      assertOk(res, 'Unable to add team member.');
    }
    const row = res.data;
    return {
      id: row.id,
      name: row.member_name,
      email: row.member_email,
      r: row.role,
      isPrimaryOwner: !!row.is_primary_owner
    };
  },

  async createAuditLog(userId, entry) {
    try {
      await supabase.from('audit_logs').insert({
        user_id: userId,
        actor_name: entry.by,
        action: entry.a,
        entity_type: entry.e,
        entity_ref: entry.id != null ? String(entry.id) : null,
        before_state: entry.before ?? null,
        after_state: entry.after ?? null
      });
    } catch {
      // Non-blocking secondary audit write
    }
  },

  // ---------------- UPDATE ITEMS ----------------
  async updateWorkspace(userId, patch) {
    const row = assertOk(
      await supabase
        .from('workspaces')
        .update(patch)
        .eq('user_id', userId)
        .select('*')
        .single(),
      'Unable to update workspace settings.'
    );
    return mapWorkspaceRow(row, row.name);
  },

  async updateAccount(userId, code, patch) {
    const row = assertOk(
      await supabase
        .from('chart_of_accounts')
        .update(patch)
        .eq('user_id', userId)
        .eq('code', String(code))
        .select('*')
        .single(),
      'Unable to update account.'
    );
    return mapAccountRow(row);
  },

  async updateVoucher(userId, id, patch) {
    const row = assertOk(
      await supabase
        .from('vouchers')
        .update(patch)
        .eq('user_id', userId)
        .eq('id', id)
        .select('*')
        .single(),
      'Unable to update voucher.'
    );
    return mapVoucherRow(row);
  },

  async updateBankMatch(userId, lineKey, matchedEntryId) {
    assertOk(
      await supabase
        .from('bank_transactions')
        .update({ matched_entry_id: matchedEntryId || null })
        .eq('user_id', userId)
        .eq('line_key', lineKey),
      'Unable to update bank match.'
    );
  },

  async clearBankMatchByEntry(userId, entryId) {
    assertOk(
      await supabase
        .from('bank_transactions')
        .update({ matched_entry_id: null })
        .eq('user_id', userId)
        .eq('matched_entry_id', entryId),
      'Unable to clear bank match.'
    );
  },

  async updateRecurringNextDate(userId, id, nextDate) {
    assertOk(
      await supabase
        .from('recurring_schedules')
        .update({ next_date: nextDate })
        .eq('user_id', userId)
        .eq('id', id),
      'Unable to update recurring schedule.'
    );
  },

  async markImportBatchUndone(userId, id) {
    assertOk(
      await supabase
        .from('import_batches')
        .update({ undone: true })
        .eq('user_id', userId)
        .eq('id', id),
      'Unable to update import batch.'
    );
  },

  async updateTeamMemberRole(userId, memberId, role) {
    const cleanRole = String(role || '').trim().toUpperCase();
    const data = assertOk(
      await supabase
        .from('team_members')
        .update({ role: cleanRole })
        .eq('user_id', userId)
        .eq('id', memberId)
        .select('*'),
      'Unable to update team role.'
    );
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Team member was not found or you do not have permission to update this role.');
    }
    return {
      id: data[0].id,
      name: data[0].member_name,
      email: data[0].member_email,
      r: data[0].role,
      isPrimaryOwner: !!data[0].is_primary_owner
    };
  },

  async updateTeamMemberName(userId, memberEmail, name) {
    const cleanEmail = String(memberEmail || '').trim().toLowerCase();
    const cleanName = String(name || '').trim().slice(0, 80);
    if (!cleanEmail || !cleanName) return;
    await supabase
      .from('team_members')
      .update({ member_name: cleanName })
      .eq('user_id', userId)
      .ilike('member_email', cleanEmail);
  },

  // ---------------- DELETE ITEMS ----------------
  async deleteAccount(userId, code) {
    assertOk(
      await supabase
        .from('chart_of_accounts')
        .delete()
        .eq('user_id', userId)
        .eq('code', String(code)),
      'Unable to delete account.'
    );
  },

  async deleteUnusedAccounts(userId, keepCodes) {
    if (!keepCodes.length) {
      assertOk(
        await supabase.from('chart_of_accounts').delete().eq('user_id', userId),
        'Unable to clear accounts.'
      );
      return;
    }
    const { data: allRows, error: listErr } = await supabase
      .from('chart_of_accounts')
      .select('id, code')
      .eq('user_id', userId);
    if (listErr) throw new Error(listErr.message || 'Unable to inspect accounts.');
    const keepSet = new Set(keepCodes.map(String));
    const toDelete = (allRows || []).filter((r) => !keepSet.has(String(r.code))).map((r) => r.id);
    if (toDelete.length) {
      assertOk(
        await supabase.from('chart_of_accounts').delete().eq('user_id', userId).in('id', toDelete),
        'Unable to clear unused accounts.'
      );
    }
  },

  async deleteVoucher(userId, id) {
    assertOk(
      await supabase.from('vouchers').delete().eq('user_id', userId).eq('id', id),
      'Unable to delete voucher.'
    );
  },

  async deleteDraft(userId, id) {
    assertOk(
      await supabase.from('voucher_drafts').delete().eq('user_id', userId).eq('id', id),
      'Unable to delete draft.'
    );
  },

  async deleteTeamMember(userId, memberId) {
    const data = assertOk(
      await supabase
        .from('team_members')
        .delete()
        .eq('user_id', userId)
        .eq('id', memberId)
        .select('id'),
      'Unable to delete team member.'
    );
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Team member was not found or could not be removed.');
    }
  },

  async clearTransactionRecords(userId) {
    const tables = [
      'vouchers',
      'voucher_drafts',
      'parties',
      'bank_transactions',
      'bank_rules',
      'recurring_schedules',
      'import_batches',
      'gstr2b_records',
      'audit_logs'
    ];
    await Promise.all(
      tables.map(async (tbl) =>
        assertOk(await supabase.from(tbl).delete().eq('user_id', userId), 'Unable to clear ' + tbl)
      )
    );
  },

  async clearAuditLogs(userId) {
    assertOk(
      await supabase.from('audit_logs').delete().eq('user_id', userId),
      'Unable to clear audit logs.'
    );
  },

  // ---------------- FILE REFERENCE HELPERS ----------------
  async clearVoucherAttachment(userId, voucherId) {
    assertOk(
      await supabase
        .from('vouchers')
        .update({ attachment_ref: '' })
        .eq('user_id', userId)
        .eq('id', voucherId),
      'Unable to clear voucher attachment reference.'
    );
  },

  async clearImportBatchFile(userId, batchId) {
    const res = await supabase
      .from('import_batches')
      .update({ file_path: '', file_name: '' })
      .eq('user_id', userId)
      .eq('id', batchId);
    if (res.error && !isMissingColumnError(res.error)) {
      throw new Error(res.error.message || 'Unable to clear import file reference.');
    }
  },

  async clearBankFilePath(userId, accountCode, filePath) {
    const res = await supabase
      .from('bank_transactions')
      .update({ file_path: '', file_name: '' })
      .eq('user_id', userId)
      .eq('account_code', String(accountCode))
      .eq('file_path', filePath);
    if (res.error && !isMissingColumnError(res.error)) {
      throw new Error(res.error.message || 'Unable to clear bank statement file reference.');
    }
  },

  async clearGstr2bFilePath(userId, filePath) {
    const res = await supabase
      .from('gstr2b_records')
      .update({ file_path: '', file_name: '' })
      .eq('user_id', userId)
      .eq('file_path', filePath);
    if (res.error && !isMissingColumnError(res.error)) {
      throw new Error(res.error.message || 'Unable to clear GSTR-2B file reference.');
    }
  }
};
