/** Einstieg des eigenen Prozesses für ERiC */
import { loadEric } from './ericapi.ts'
import { port, serve } from './job.ts'

serve(port(), loadEric)
