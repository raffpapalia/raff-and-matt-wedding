import { formatAud } from './RegistryClient';

// Where to send a bank transfer and what reference to quote. Shown in the gift
// panel when a guest picks bank transfer, and again in the "your gift by bank
// transfer" card if they come back before it's been marked received.

export type TransferDetails = {
  payid: string;
  payidName: string;
  instructions: string;
  bankBsb: string;
  bankAccountNumber: string;
  bankAccountName: string;
  referenceCode: string;
  total: number;
};

export default function BankDetails({ details }: { details: TransferDetails }) {
  return (
    <>
      {details.payid && (
        <div className="mr-reg-section">
          <span className="mr-reg-label">PayID</span>
          <div className="mr-reg-payid">{details.payid}</div>
          {details.payidName && (
            <p className="mr-reg-desc" style={{ marginTop: 8 }}>
              Account name: {details.payidName}
            </p>
          )}
        </div>
      )}

      {details.bankBsb && (
        <div className="mr-reg-section">
          <span className="mr-reg-label">Bank transfer</span>
          <div className="mr-reg-payid">BSB {details.bankBsb}</div>
          <div className="mr-reg-payid" style={{ marginTop: 8 }}>
            Acc {details.bankAccountNumber}
          </div>
          {details.bankAccountName && (
            <p className="mr-reg-desc" style={{ marginTop: 8 }}>
              Account name: {details.bankAccountName}
            </p>
          )}
        </div>
      )}

      <div className="mr-reg-section">
        <span className="mr-reg-label">Reference</span>
        <div className="mr-reg-payid">{details.referenceCode}</div>
        {details.instructions && (
          <p className="mr-reg-desc" style={{ marginTop: 8 }}>
            {details.instructions}
          </p>
        )}
      </div>

      <div className="mr-reg-section">
        <span className="mr-reg-label">Amount</span>
        <div className="mr-reg-payid">{formatAud(details.total)}</div>
      </div>
    </>
  );
}
