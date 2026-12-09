// "Inscriptions" tab: the visitor's own answer, then the roster.

import type { RaidDetail } from '../../../shared/types.ts'
import { MySignup } from './MySignup.tsx'
import { RosterBoard } from './RosterBoard.tsx'

export function SignupTab({ raid }: { raid: RaidDetail }) {
  return (
    <div className="flex flex-col gap-6">
      <MySignup raid={raid} />
      <RosterBoard raid={raid} />
    </div>
  )
}
