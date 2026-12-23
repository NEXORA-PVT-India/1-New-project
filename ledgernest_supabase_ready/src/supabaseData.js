import { supabase } from '/src/supabaseClient.js';

function isMissingSchemaError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return code === 'PGRST205' || code === '42P01' || msg.includes('could not find the table') || msg.includes('does not exist');
}

function assertOk(result, fallbackMessage) {
  if (result.error) {
    if (isMissingSchemaError(result.error)) {
      throw new Error('Supabase tables are not created yet. Run database/supabase_schema.sql in your Supabase SQL Editor first.');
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

function mapAccountRow(row) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    type: row.account_type,
    sys: !!row.is_system,
    on: row.is_active !== false
  };
}

function mapVoucherRow(row) {
  return {
    id: row.id,
    no: row.entry_no,
    date: row.entry_date,
    type: row.entry_type,
    party: row.party || '',
    gstin: row.gstin || '',
    pos: row.pos || '',
    narr: row.narration || '',
    lines: Array.isArray(row.lines) ? row.lines : [],
    meta: row.meta && typeof row.meta === 'object' ? row.meta : {},
    k: row.party_kind || undefined,
    ka: Number(row.party_amount || 0),
    due: row.due_date || '',
    inv: row.invoice_no || '',
    autoRev: row.auto_reverse_date || '',
    att: row.attachment_ref || '',
    src: row.source || '',
    ref: row.import_ref || '',
    total: Number(row.total_paise || 0),
    status: row.status || 'POSTED',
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
    const userId = user.id;
    const email = typeof user.email === 'string' ? user.email.toLowerCase() : '';
    const meta = user.user_metadata || {};
    const displayName = [meta.first_name, meta.last_name].filter(Boolean).join(' ').trim()
      || meta.full_name
      || (email ? email.split('@')[0] : 'User');
    const defaultBizName = meta.business_name || 'ABLE Heat Engineering';

    const wsRes = await supabase
      .from('workspaces')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (wsRes.error) {
      if (isMissingSchemaError(wsRes.error)) {
        return {
          schemaReady: false,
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
          team: [{ id: userId, name: displayName, email, r: 'OWNER', isPrimaryOwner: true }],
          audit: []
        };
      }
      throw new Error(wsRes.error.message || 'Unable to load workspace settings.');
    }

    let workspaceRow = wsRes.data;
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
      supabase.from('vouchers').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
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
    const teamRows = assertOk(teamRes, 'Unable to load team members.');
    const auditRows = assertOk(auditRes, 'Unable to load audit logs.');

    if (email && !teamRows.some((m) => m.is_primary_owner || (m.member_email || '').toLowerCase() === email)) {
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
        m: r.matched_entry_id || null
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
        tax: Number(r.tax_paise || 0)
      })),
      imports: importRows.map((r) => ({
        id: r.id,
        h: r.file_hash,
        ids: Array.isArray(r.entry_ids) ? r.entry_ids : [],
        undone: !!r.undone,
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
    const data = assertOk(
      await supabase
        .from('bank_transactions')
        .insert(
          rows.map((r) => ({
            user_id: userId,
            line_key: r.k,
            account_code: String(r.ac),
            tx_date: r.date,
            description: r.desc || '',
            amount_paise: Number(r.amt),
            matched_entry_id: r.m || null
          }))
        )
        .select('*'),
      'Unable to save imported bank lines.'
    );
    return data.map((r) => ({
      id: r.id,
      k: r.line_key,
      ac: r.account_code,
      date: r.tx_date,
      desc: r.description || '',
      amt: Number(r.amount_paise),
      m: r.matched_entry_id || null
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

  async replaceGstr2bRecords(userId, records) {
    assertOk(
      await supabase.from('gstr2b_records').delete().eq('user_id', userId),
      'Unable to clear previous GSTR-2B records.'
    );
    if (!records.length) return [];
    const data = assertOk(
      await supabase
        .from('gstr2b_records')
        .insert(
          records.map((r) => ({
            user_id: userId,
            supplier_gstin: r.g || '',
            invoice_no: r.n || '',
            taxable_paise: Number(r.tx || 0),
            tax_paise: Number(r.tax || 0)
          }))
        )
        .select('*'),
      'Unable to save GSTR-2B records.'
    );
    return data.map((r) => ({
      id: r.id,
      g: r.supplier_gstin || '',
      n: r.invoice_no || '',
      tx: Number(r.taxable_paise || 0),
      tax: Number(r.tax_paise || 0)
    }));
  },

  async createImportBatch(userId, batch) {
    const row = assertOk(
      await supabase
        .from('import_batches')
        .insert({
          user_id: userId,
          file_hash: batch.h,
          entry_ids: batch.ids || [],
          undone: !!batch.undone
        })
        .select('*')
        .single(),
      'Unable to save import batch.'
    );
    return {
      id: row.id,
      h: row.file_hash,
      ids: Array.isArray(row.entry_ids) ? row.entry_ids : [],
      undone: !!row.undone,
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
    const row = assertOk(
      await supabase
        .from('team_members')
        .insert({
          user_id: userId,
          member_name: member.name,
          member_email: member.email,
          role: member.role,
          is_primary_owner: false
        })
        .select('*')
        .single(),
      'Unable to add team member.'
    );
    return {
      id: row.id,
      name: row.member_name,
      email: row.member_email,
      r: row.role,
      isPrimaryOwner: false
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
    assertOk(
      await supabase
        .from('team_members')
        .update({ role })
        .eq('user_id', userId)
        .eq('id', memberId),
      'Unable to update team role.'
    );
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
    assertOk(
      await supabase.from('team_members').delete().eq('user_id', userId).eq('id', memberId),
      'Unable to delete team member.'
    );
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
  }
};
