/** Eigener Prozess mit dem Nachbau von ERiC */
import { port, serve } from '../src/elster/job.ts'
import { loadFake } from './fake-eric.ts'

serve(port(), loadFake)
