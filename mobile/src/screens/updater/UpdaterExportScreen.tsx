import React from 'react';
import { updaterService } from '../../services/updaterService';
import { CsvExportPanel } from '../../components/CsvExportPanel';

/** Fields returned by GET /updater/export/, in CSV column order. */
const UPDATER_EXPORT_COLUMNS = ['id', 'order_id', 'update_type', 'old_value', 'new_value', 'description', 'created_at'];

const UpdaterExportScreen = () => (
  <CsvExportPanel
    copyNamespace="updaterLists"
    filePrefix="updater_logs"
    columns={UPDATER_EXPORT_COLUMNS}
    fetchRows={(params) => updaterService.exportData(params)}
  />
);

export default UpdaterExportScreen;
