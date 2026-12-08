import React from 'react';
import {MqttPipelineEvent} from '../edge/types';

interface MqttPipelineTrayProps {
  events: MqttPipelineEvent[];
  title?: string;
}

export const MqttPipelineTray: React.FC<MqttPipelineTrayProps> = ({
  events,
  title = 'Edge Server & Encrypted Cloud Pipeline Stream',
}) => {
  return (
    <section className="bg-white border border-slate-200 rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <span className="text-xs font-mono text-slate-500">
          amqtt Broker · edge_server.py · edge_records.db (AES-256-GCM) · cloud.py (Paillier)
        </span>
      </div>

      {events.length === 0 ? (
        <p className="text-xs text-slate-500 py-4">
          Start or step the virtual device to observe MQTT messages, pseudonymized patient IDs, and encrypted edge-to-cloud payloads.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 font-medium">
                <th className="py-2 pr-3 whitespace-nowrap">Time</th>
                <th className="py-2 pr-3 whitespace-nowrap">MQTT Topic</th>
                <th className="py-2 pr-3 whitespace-nowrap">Pseudonym</th>
                <th className="py-2 pr-3 whitespace-nowrap">Edge Reading</th>
                <th className="py-2 pr-3 whitespace-nowrap">Edge Status</th>
                <th className="py-2 pr-3 whitespace-nowrap">AES-256-GCM Cipher</th>
                <th className="py-2 whitespace-nowrap">Paillier Cloud</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {events.slice(0, 6).map((ev) => {
                const statusColor =
                  ev.severity === 'critical'
                    ? 'text-red-700 font-semibold'
                    : ev.severity === 'warning'
                    ? 'text-amber-700 font-semibold'
                    : 'text-emerald-700';
                const glyph =
                  ev.severity === 'critical'
                    ? '✖'
                    : ev.severity === 'warning'
                    ? '▲'
                    : '●';
                return (
                  <tr key={ev.id} className="hover:bg-slate-50">
                    <td className="py-1.5 pr-3 text-slate-500 whitespace-nowrap">
                      {ev.timestamp}
                    </td>
                    <td className="py-1.5 pr-3 text-slate-700 whitespace-nowrap">
                      {ev.topic}
                    </td>
                    <td className="py-1.5 pr-3 text-slate-900 whitespace-nowrap">
                      {ev.pseudonymId}
                    </td>
                    <td className="py-1.5 pr-3 text-slate-700 whitespace-nowrap">
                      {ev.summaryPayload}
                    </td>
                    <td className={`py-1.5 pr-3 whitespace-nowrap ${statusColor}`}>
                      {glyph} {ev.edgeStatus}
                    </td>
                    <td className="py-1.5 pr-3 text-slate-500 whitespace-nowrap">
                      0x{ev.encryptedHexPreview}
                    </td>
                    <td className="py-1.5 text-slate-500 whitespace-nowrap">
                      E({ev.paillierCipherPreview})
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
