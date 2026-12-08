import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {AlertTriangle, CheckCircle2, Lock, RefreshCw, ShieldAlert, Unlock} from 'lucide-react';
import {
  createPaillierKeyPair,
  decryptAesGcm,
  encryptAesGcm,
  EncryptedSqliteRow,
  flipOneByteInHex,
  generateAes256Key,
  paillierDecrypt,
  paillierEncrypt,
  paillierHomomorphicAdd,
  pseudonymizePatientId,
} from '../edge/security';
import {CaseStudyEvidence} from '../edge/types';

interface StorageSecurityViewProps {
  onUpdateEvidence: (patch: Partial<CaseStudyEvidence>) => void;
}

const SAMPLE_SPO2_BATCH = [98, 97, 96, 95, 95, 94, 93, 92, 91, 90, 89, 88, 88, 87, 86, 85, 84, 83, 82, 81];

export const StorageSecurityView: React.FC<StorageSecurityViewProps> = ({
  onUpdateEvidence,
}) => {
  const [aesKey, setAesKey] = useState<CryptoKey | null>(null);
  const [rows, setRows] = useState<EncryptedSqliteRow[]>([]);
  const [tamperedRowId, setTamperedRowId] = useState<number | null>(null);
  const [tamperStatus, setTamperStatus] = useState<{
    state: 'idle' | 'verified' | 'error';
    message: string;
  }>({state: 'idle', message: 'Run decrypt_report.py to verify AES-256-GCM tags and Paillier average.'});
  const [decryptedAvg, setDecryptedAvg] = useState<number | null>(null);
  const [cloudCiphertexts, setCloudCiphertexts] = useState<string[]>([]);
  const [cloudCipherProduct, setCloudCipherProduct] = useState<string>('');

  const paillier = useMemo(() => createPaillierKeyPair(), []);

  const initializeBatch = useCallback(async () => {
    const key = await generateAes256Key();
    const pid = await pseudonymizePatientId('P001');
    const createdRows: EncryptedSqliteRow[] = [];
    const ciphers: bigint[] = [];

    for (let i = 0; i < SAMPLE_SPO2_BATCH.length; i++) {
      const spo2 = SAMPLE_SPO2_BATCH[i];
      const payload = {
        pseudonymId: pid,
        step: i + 1,
        spo2,
        fio2: 0.4,
      };
      const {ivHex, ciphertextHex} = await encryptAesGcm(key, payload);
      createdRows.push({
        id: i + 1,
        pseudonymId: pid,
        deviceType: 'oximeter',
        timestamp: `T+${String(i + 1).padStart(2, '0')}s`,
        ivHex,
        ciphertextHex,
        plaintextPreview: JSON.stringify(payload),
      });

      const c = paillierEncrypt(paillier.publicKey, spo2, BigInt(1013 + i * 97));
      ciphers.push(c);
    }

    let runningProd = ciphers[0];
    for (let i = 1; i < ciphers.length; i++) {
      runningProd = paillierHomomorphicAdd(paillier.publicKey, runningProd, ciphers[i]);
    }

    setAesKey(key);
    setRows(createdRows);
    setTamperedRowId(null);
    setDecryptedAvg(null);
    setCloudCiphertexts(ciphers.slice(0, 4).map((c) => c.toString(16).slice(0, 18)));
    setCloudCipherProduct(runningProd.toString(16));
    setTamperStatus({
      state: 'idle',
      message: 'Generated 20 AES-256-GCM records in edge_records.db and Paillier ciphertexts for cloud.py.',
    });
  }, [paillier]);

  useEffect(() => {
    void initializeBatch();
  }, [initializeBatch]);

  const handleTamperRow = (rowId: number) => {
    setRows((prev) =>
      prev.map((r) =>
        r.id === rowId
          ? {...r, ciphertextHex: flipOneByteInHex(r.ciphertextHex, 4)}
          : r
      )
    );
    setTamperedRowId(rowId);
    setDecryptedAvg(null);
    setTamperStatus({
      state: 'idle',
      message: `Modified 1 byte in record #${rowId}. Run decrypt_report.py to test tamper detection.`,
    });
  };

  const handleDecryptReport = async () => {
    if (!aesKey || rows.length === 0) return;

    try {
      for (const r of rows) {
        await decryptAesGcm(aesKey, r.ivHex, r.ciphertextHex);
      }

      // Compute Paillier encrypted sum in cloud using ONLY public key, then decrypt on trusted side
      let encSum = paillierEncrypt(paillier.publicKey, SAMPLE_SPO2_BATCH[0], 1013n);
      for (let i = 1; i < SAMPLE_SPO2_BATCH.length; i++) {
        const c = paillierEncrypt(
          paillier.publicKey,
          SAMPLE_SPO2_BATCH[i],
          BigInt(1013 + i * 97)
        );
        encSum = paillierHomomorphicAdd(paillier.publicKey, encSum, c);
      }
      const sum = paillierDecrypt(paillier.publicKey, paillier.privateKey, encSum);
      const avg = Number((sum / SAMPLE_SPO2_BATCH.length).toFixed(2));
      setDecryptedAvg(avg);
      setTamperStatus({
        state: 'verified',
        message: `All ${rows.length} AES-256-GCM tags verified. Trusted Paillier decryption revealed average SpO2 = ${avg}% (sum = ${sum} / ${SAMPLE_SPO2_BATCH.length}).`,
      });
      onUpdateEvidence({
        securityDecryptedAvg: avg,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setDecryptedAvg(null);
      setTamperStatus({
        state: 'error',
        message: msg,
      });
      onUpdateEvidence({
        securityTamperTested: true,
        securityTamperError: msg,
      });
    }
  };

  const handleRestoreBackup = async () => {
    await initializeBatch();
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-blue-700 font-medium">
            Healthcare Realization · Storage & Cloud Privacy
          </p>
          <h2 className="text-lg font-semibold text-slate-900 mt-0.5">
            AES-256-GCM Storage, Pseudonymization & Paillier Cloud Summation
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDecryptReport}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Unlock className="w-3.5 h-3.5" />
            Run decrypt_report.py
          </button>
          <button
            type="button"
            onClick={() => handleTamperRow(3)}
            disabled={tamperedRowId !== null}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-300 rounded-md hover:bg-amber-100 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Flip 1 Byte (Tamper Test)
          </button>
          <button
            type="button"
            onClick={handleRestoreBackup}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Restore Backup
          </button>
        </div>
      </section>

      {/* Live Verification Banner */}
      <section
        data-testid="security-status-banner"
        className={`border rounded-lg p-4 flex items-start gap-3 ${
          tamperStatus.state === 'error'
            ? 'bg-red-50 border-red-200 text-red-900'
            : tamperStatus.state === 'verified'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
            : 'bg-white border-slate-200 text-slate-800'
        }`}
      >
        {tamperStatus.state === 'error' ? (
          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
        ) : tamperStatus.state === 'verified' ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
        ) : (
          <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
        )}
        <div className="text-xs space-y-1">
          <p className="font-semibold">
            {tamperStatus.state === 'error'
              ? 'Tamper Detection Triggered (InvalidTag)'
              : tamperStatus.state === 'verified'
              ? 'Trusted Side Decryption Succeeded'
              : 'Edge-to-Cloud Cryptographic State Ready'}
          </p>
          <p className="font-mono">{tamperStatus.message}</p>
        </div>
      </section>

      {/* Architecture 3-Column Pipeline */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <h3 className="text-sm font-semibold text-slate-900">
            1. Pseudonymization at Edge
          </h3>
          <p className="text-xs text-slate-600">
            Raw patient identifier <code className="font-mono bg-slate-100 px-1 rounded">P001</code> is hashed with a salted SHA-256 digest before edge logging or storage.
          </p>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded font-mono text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-500">Raw Input ID:</span>
              <span className="text-slate-900">P001</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Coded Edge ID:</span>
              <span className="text-blue-700 font-semibold">
                {rows[0]?.pseudonymId ?? 'PID-...'}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <h3 className="text-sm font-semibold text-slate-900">
            2. Paillier Cloud Aggregation (Public Key Only)
          </h3>
          <p className="text-xs text-slate-600">
            <code className="font-mono bg-slate-100 px-1 rounded">cloud.py</code> multiplies ciphertexts modulo n&sup2; without ever seeing raw SpO2 values or the private key.
          </p>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded font-mono text-[11px] space-y-1 overflow-hidden">
            <div className="text-slate-500">
              Public Modulus n = {paillier.publicKey.n.toString().slice(0, 14)}...
            </div>
            <div className="text-slate-700 truncate">
              Sample c_i: {cloudCiphertexts.join(', ')}
            </div>
            <div className="text-blue-700 truncate font-semibold">
              Encrypted Sum &Pi;c_i: 0x{cloudCipherProduct.slice(0, 26)}...
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <h3 className="text-sm font-semibold text-slate-900">
            3. Trusted Private Key Decryption
          </h3>
          <p className="text-xs text-slate-600">
            Only the trusted clinic side holds the Paillier private key (&lambda;, &mu;) to recover the aggregate sum and compute the batch average.
          </p>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded font-mono text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-500">Batch Size:</span>
              <span className="text-slate-900">{SAMPLE_SPO2_BATCH.length} readings</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Decrypted Average:</span>
              <span className="text-emerald-700 font-semibold">
                {decryptedAvg !== null ? `${decryptedAvg}% SpO2` : 'Locked (Run report)'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Encrypted SQLite Inspector */}
      <section className="bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
          <h3 className="text-sm font-semibold text-slate-900">
            SQLite Storage Inspector (edge_records.db — Unreadable Encrypted Data)
          </h3>
          <span className="text-xs text-slate-500">
            Showing first 8 of {rows.length} stored records
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Pseudonym</th>
                <th className="py-2 pr-3">Time</th>
                <th className="py-2 pr-3">IV (96-bit)</th>
                <th className="py-2 pr-3">AES-256-GCM Ciphertext + Auth Tag</th>
                <th className="py-2">Integrity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.slice(0, 8).map((row) => {
                const isTampered = row.id === tamperedRowId;
                return (
                  <tr
                    key={row.id}
                    className={isTampered ? 'bg-red-50/80' : 'hover:bg-slate-50'}
                  >
                    <td className="py-2 pr-3 text-slate-700">{row.id}</td>
                    <td className="py-2 pr-3 text-slate-900">{row.pseudonymId}</td>
                    <td className="py-2 pr-3 text-slate-500">{row.timestamp}</td>
                    <td className="py-2 pr-3 text-slate-500">{row.ivHex.slice(0, 16)}...</td>
                    <td className="py-2 pr-3 text-slate-700">
                      {row.ciphertextHex.slice(0, 44)}...
                    </td>
                    <td className="py-2">
                      {isTampered ? (
                        <span className="text-red-700 font-semibold">✖ 1 Byte Altered</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleTamperRow(row.id)}
                          className="text-blue-600 hover:underline cursor-pointer"
                        >
                          Tamper Row
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Student Task Explanation */}
      <section className="bg-white border border-slate-200 rounded-lg p-4">
        <h3 className="text-sm font-semibold text-slate-900 mb-1.5">
          Student Task: Why One Laptop Only Illustrates Role Separation
        </h3>
        <p className="text-xs text-slate-600 leading-relaxed">
          On a single student laptop, <code className="font-mono bg-slate-100 px-1 rounded">edge_server.py</code>, <code className="font-mono bg-slate-100 px-1 rounded">cloud.py</code>, and <code className="font-mono bg-slate-100 px-1 rounded">decrypt_report.py</code> all execute under the same OS user and read cryptographic keys stored inside the same local folder. While the scripts logically separate duties (the cloud script only loads the Paillier public key and never reads the AES or Paillier private keys), true security enforcement requires physically separate trust boundaries—storing the AES key in an edge Hardware Security Module (HSM), isolating the cloud server on an untrusted host with zero access to private keys, and keeping the Paillier private key inside an air-gapped or clinic-only HSM/KMS.
        </p>
      </section>
    </div>
  );
};
