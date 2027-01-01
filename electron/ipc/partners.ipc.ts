/**
 * Agina POS - Partners IPC Handlers
 */

import { PartnerService } from '../services/partner.service';
import { SessionService } from '../services/session.service';
import { PrintService } from '../printing/print.service';
import { guardedHandle } from './permissions';

export function registerPartnersHandlers(): void {
  const partnerService = new PartnerService();
  const printService = new PrintService();

  guardedHandle('partners:list', () => {
    return partnerService.listPartners();
  });

  guardedHandle(
    'partners:withdraw',
    (_event, amountPiasters: number, reason: string, partnerPin: string, partnerUserId?: string, shiftId?: string) => {
      const session = SessionService.getSession()!;
      const targetPartnerId = partnerUserId || session.id;
      return partnerService.withdrawCash({
        actorId: session.id,
        partnerUserId: targetPartnerId,
        amountPiasters,
        reason,
        partnerPin,
        shiftId,
      });
    }
  );

  guardedHandle(
    'partners:recordExpense',
    (_event, partnerUserId: string, amountPiasters: number, categoryId: string, reason: string, partnerPin: string) => {
      const session = SessionService.getSession()!;
      return partnerService.recordPartnerExpense({
        actorId: session.id,
        partnerUserId,
        amountPiasters,
        categoryId,
        reason,
        partnerPin,
      });
    }
  );

  guardedHandle('partners:statement', (_event, partnerId?: string, from?: string, to?: string) => {
    const session = SessionService.getSession()!;
    // Partner may ONLY view their own statement; reject requesting another partner's statement
    if ((session.role as string) === 'partner') {
      if (partnerId && partnerId !== session.id) {
        throw new Error('ليست لديك صلاحية لعرض كشف شريك آخر');
      }
      return partnerService.getStatement(session.id, from, to);
    }
    if (!partnerId) {
      throw new Error('مطلوب تحديد الشريك');
    }
    return partnerService.getStatement(partnerId, from, to);
  });

  guardedHandle('partners:compare', (_event, from?: string, to?: string) => {
    return partnerService.comparePartners(from, to);
  });

  guardedHandle(
    'partners:settle',
    (
      _event,
      partnerId: string,
      period: { start: string; end: string },
      signedName: string,
      ownerPin: string
    ) => {
      const owner = SessionService.getSession()!;
      return partnerService.settlePartner({
        ownerId: owner.id,
        partnerId,
        periodStart: period.start,
        periodEnd: period.end,
        signedName,
        ownerPin,
      });
    }
  );

  guardedHandle('partners:reverse', (_event, transactionId: string, reason: string) => {
    const owner = SessionService.getSession()!;
    return partnerService.reverseTransaction(owner.id, transactionId, reason);
  });

  guardedHandle('partners:printStatement', (_event, partnerId: string, from?: string, to?: string) => {
    const session = SessionService.getSession()!;
    if ((session.role as string) === 'partner' && partnerId !== session.id) {
      throw new Error('ليست لديك صلاحية لطباعة كشف شريك آخر');
    }
    const statement = partnerService.getStatement(partnerId, from, to);
    return printService.enqueue('partner_statement', null, statement);
  });
}
