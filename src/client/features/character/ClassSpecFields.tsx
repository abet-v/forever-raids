// Class, main spec and offspec pickers, with class colours and spec icons.

import { CLASS_LIST, CLASSES } from '../../../shared/game/classes.ts'
import { specsOfClass } from '../../../shared/game/specs.ts'
import type { ClassKey, Role, SpecKey } from '../../../shared/types.ts'
import { Segmented } from '../../components/ui.tsx'
import { RoleIcon, WowIcon } from '../../components/wow.tsx'
import { withClass, withSpec, type ClassSpecValue } from './characterForm.ts'

const NO_OFFSPEC = 'none'

function Legend({ children }: { children: string }) {
  return <legend className="mb-1.5 text-sm font-medium text-ink">{children}</legend>
}

/** Class picker alone (the add form starts with no class chosen). */
export function ClassPicker({ value, onChange }: { value: ClassKey | null; onChange: (cls: ClassKey) => void }) {
  return (
    <fieldset>
      <Legend>Classe</Legend>
      <Segmented
        ariaLabel="Classe"
        value={value}
        onChange={onChange}
        className="gap-1"
        options={CLASS_LIST.map((c) => ({
          key: c.key,
          title: c.nameFr,
          label: (
            <span className="inline-flex items-center gap-1.5">
              <WowIcon name={c.icon} size="xs" />
              <span style={{ color: c.color }}>{c.nameFr}</span>
            </span>
          ),
        }))}
      />
    </fieldset>
  )
}

function SpecOptionLabel({ icon, name, role }: { icon: string; name: string; role: Role }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <WowIcon name={icon} size="xs" />
      <span>{name}</span>
      <RoleIcon role={role} className="size-3.5" />
    </span>
  )
}

/** Main spec and offspec of a class. */
export function SpecPickers({ value, onChange }: { value: ClassSpecValue; onChange: (v: ClassSpecValue) => void }) {
  const specs = specsOfClass(value.cls)
  const offspecs = specs.filter((s) => s.key !== value.spec)
  return (
    <>
      <fieldset>
        <Legend>Spé principale</Legend>
        <Segmented<SpecKey>
          ariaLabel={`Spé principale (${CLASSES[value.cls].nameFr})`}
          value={value.spec}
          onChange={(spec) => onChange(withSpec(value, spec))}
          options={specs.map((s) => ({
            key: s.key,
            title: s.nameEn,
            label: <SpecOptionLabel icon={s.icon} name={s.nameFr} role={s.role} />,
          }))}
        />
      </fieldset>
      <fieldset>
        <Legend>Offspec</Legend>
        <Segmented<SpecKey>
          ariaLabel="Offspec"
          value={value.offspec ?? NO_OFFSPEC}
          onChange={(key) => onChange({ ...value, offspec: key === NO_OFFSPEC ? null : key })}
          options={[
            { key: NO_OFFSPEC, label: 'Aucune' },
            ...offspecs.map((s) => ({
              key: s.key,
              title: s.nameEn,
              label: <SpecOptionLabel icon={s.icon} name={s.nameFr} role={s.role} />,
            })),
          ]}
        />
      </fieldset>
    </>
  )
}

/** Class + specs, for forms where the class is always set. */
export function ClassSpecFields({ value, onChange }: { value: ClassSpecValue; onChange: (v: ClassSpecValue) => void }) {
  return (
    <>
      <ClassPicker value={value.cls} onChange={(cls) => onChange(withClass(value, cls))} />
      <SpecPickers value={value} onChange={onChange} />
    </>
  )
}
