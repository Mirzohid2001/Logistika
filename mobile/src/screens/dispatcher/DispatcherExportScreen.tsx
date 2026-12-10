import React from 'react';
import { dispatcherService } from '../../services/dispatcherService';
import { CsvExportPanel } from '../../components/CsvExportPanel';

/** Fields returned by GET /dispatcher/export/, in CSV column order. */
const DISPATCHER_EXPORT_COLUMNS = ['id', 'order_id', 'driver', 'driver_phone', 'status', 'assigned_at', 'notes'];

const DispatcherExportScreen = () => (
  <CsvExportPanel
    copyNamespace="dispatcherLists"
    filePrefix="dispatcher_assignments"
    columns={DISPATCHER_EXPORT_COLUMNS}
    fetchRows={(params) => dispatcherService.exportData(params)}
  />
);

export default DispatcherExportScreen;
