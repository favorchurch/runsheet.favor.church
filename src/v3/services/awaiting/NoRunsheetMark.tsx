import { DocumentPlusIcon } from '@heroicons/react/24/outline';
import { NO_RUNSHEET_YET } from '../global/model';

/** Issue 625: the mark of an event that has no runsheet yet. Dashed, as something still to be made. */
export function NoRunsheetMark() {
  return (
    <span className="v3-aw-mark">
      <DocumentPlusIcon aria-hidden="true" className="v3-ic-s" />
      {NO_RUNSHEET_YET}
    </span>
  );
}
